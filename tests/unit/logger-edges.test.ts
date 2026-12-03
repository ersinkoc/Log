/**
 * Logger paths that the main logger tests do not reach: error serialization,
 * failing flush/close, defaults, and contexts changed by plugins.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createLogger } from '../../src/logger.js';
import { bufferEntry } from '../../src/plugins/optional/buffer.js';
import { formatJson } from '../../src/utils/format.js';
import type { LogContext, LogEntry, Logger, Transport } from '../../src/types.js';
import type { Plugin } from '@oxog/types';

function memory(): Transport & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  return { name: 'memory', entries, write: (entry) => void entries.push(entry) };
}

const contextOf = (logger: Logger): LogContext =>
  (logger as unknown as { _getContext(): LogContext })._getContext();

afterEach(() => {
  vi.restoreAllMocks();
});

describe('error serialization', () => {
  it('keeps code, custom fields and the cause chain', () => {
    const transport = memory();
    const log = createLogger({ transports: [transport] });
    const root = new Error('root') as Error & { code?: string };
    root.code = 'EROOT';
    const err = new Error('outer', { cause: root }) as Error & {
      code?: string;
      requestId?: string;
    };
    err.code = 'EOUTER';
    err.requestId = 'r1';

    log.error(err);

    const out = JSON.parse(formatJson(transport.entries[0]!)) as { err: Record<string, unknown> };
    expect(out.err).toMatchObject({
      name: 'Error',
      message: 'outer',
      code: 'EOUTER',
      requestId: 'r1',
    });
    expect(out.err.cause).toMatchObject({ name: 'Error', message: 'root', code: 'EROOT' });
  });

  it('marks a cause cycle as [Circular] and keeps non-Error causes', () => {
    const transport = memory();
    const log = createLogger({ transports: [transport] });
    const a = new Error('a');
    const b = new Error('b', { cause: a });
    (a as Error & { cause?: unknown }).cause = b;
    log.error(a);
    log.error(new Error('plain', { cause: { reason: 'timeout' } }));

    const cyclic = transport.entries[0]!.err!;
    expect((cyclic.cause as Record<string, unknown>).message).toBe('b');
    expect((cyclic.cause as Record<string, unknown>).cause).toBe('[Circular]');
    expect(transport.entries[1]!.err!.cause).toEqual({ reason: 'timeout' });
  });

  it('reads a non-enumerable code, reports throwing getters and keeps a __proto__ field', () => {
    const transport = memory();
    const log = createLogger({ transports: [transport] });
    const err = new Error('odd');
    Object.defineProperty(err, 'code', { value: 'EHIDDEN', enumerable: false });
    Object.defineProperty(err, 'detail', {
      enumerable: true,
      get() {
        throw new Error('nope');
      },
    });
    Object.defineProperty(err, '__proto__', { value: { polluted: true }, enumerable: true });

    log.error(err);

    const out = transport.entries[0]!.err!;
    expect(out.code).toBe('EHIDDEN');
    expect(out.detail).toBe('[Getter threw: nope]');
    expect(Object.prototype.hasOwnProperty.call(out, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
  });

  it('ignores an undefined code and a throwing key enumeration', () => {
    const transport = memory();
    const log = createLogger({ transports: [transport] });
    const withUndefinedCode = new Error('u');
    Object.defineProperty(withUndefinedCode, 'code', { value: undefined, enumerable: false });
    const proxied = new Proxy(new Error('p'), {
      ownKeys() {
        throw new Error('no keys');
      },
    });

    log.error(withUndefinedCode);
    log.error(proxied);

    expect('code' in transport.entries[0]!.err!).toBe(false);
    expect(transport.entries[1]!.err).toMatchObject({ message: 'p' });
  });
  it('describes a non-Error thrown by a getter and skips an undefined cause', () => {
    const transport = memory();
    const log = createLogger({ transports: [transport] });
    const err = new Error('odd', { cause: undefined });
    Object.defineProperty(err, 'detail', {
      enumerable: true,
      get() {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- a non-Error throw is the case under test
        throw 'plain';
      },
    });

    log.error(err);

    expect(transport.entries[0]!.err!.detail).toBe('[Getter threw: plain]');
    expect('cause' in transport.entries[0]!.err!).toBe(false);
  });
});

describe('transport failures', () => {
  function silenceStderr(): void {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  }

  it('reports flush() and close() failures, sync or async, and a non-Error write failure', async () => {
    silenceStderr();
    const failing: Transport = {
      name: 'failing',
      write() {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- a non-Error throw is the case under test
        throw 'plain string';
      },
      flush: () => Promise.reject(new Error('async flush')),
      close: () => Promise.reject(new Error('async close')),
    };
    const throwing: Transport = {
      name: 'throwing',
      write() {},
      flush() {
        throw new Error('sync flush');
      },
      close() {
        throw new Error('sync close');
      },
    };
    const log = createLogger({ transports: [failing, throwing] });
    const errors: string[] = [];
    log.on('error', ({ transport, error }) => errors.push(`${transport}: ${error.message}`));

    log.info('x');
    await log.flush();
    await log.close();

    expect(errors).toEqual([
      'failing: plain string',
      'throwing: sync flush',
      'failing: async flush',
      'throwing: sync flush',
      'failing: async flush',
      'throwing: sync close',
      'failing: async close',
    ]);
  });

  it('skips transports that do not support the environment', () => {
    const skipped = memory();
    skipped.supports = () => false;
    const used = memory();
    createLogger({ transports: [skipped, used] }).info('x');
    expect(skipped.entries).toHaveLength(0);
    expect(used.entries).toHaveLength(1);
  });

  it('closes when a plugin already destroyed the kernel', async () => {
    let kernelRef: { destroy(): Promise<void> } | undefined;
    const grabber: Plugin<LogContext> = {
      name: 'grabber',
      version: '1.0.0',
      install(kernel) {
        kernelRef = kernel as unknown as { destroy(): Promise<void> };
      },
    };
    const log = createLogger({ transports: [memory()], plugins: [grabber] });
    await kernelRef!.destroy();
    await expect(log.close()).resolves.toBeUndefined();
  });
});

describe('defaults and plugin-changed context', () => {
  it('error and fatal stay synchronous when sync only lists other levels', () => {
    const writes: string[] = [];
    const transport: Transport = {
      name: 'sync-aware',
      write: (entry) => void writes.push(`async ${entry.levelName}`),
      writeSync: (entry) => void writes.push(`sync ${entry.levelName}`),
    };
    const log = createLogger({ transports: [transport], sync: { info: true } });
    log.info('i');
    log.error('e');
    log.fatal('f');
    expect(writes).toEqual(['sync info', 'sync error', 'sync fatal']);
  });

  it('a level unknown to LEVEL_NAMES reads back as info and is inherited by children', () => {
    const transport = memory();
    const log = createLogger({ transports: [transport], level: 'warn' });
    contextOf(log).level = 35 as LogContext['level'];
    expect(log.getLevel()).toBe('info');
    const child = log.child({ c: 1 });
    expect(child.getLevel()).toBe('warn');
  });

  it('missing sync settings mean asynchronous writes', () => {
    const writes: string[] = [];
    const transport: Transport = {
      name: 'sync-aware',
      write: () => void writes.push('async'),
      writeSync: () => void writes.push('sync'),
    };
    const log = createLogger({ transports: [transport] });
    contextOf(log).syncLevels = {} as LogContext['syncLevels'];
    log.error('e');
    expect(writes).toEqual(['async']);
  });

  it('buffers with the default size and writes entries added by bufferEntry()', async () => {
    const transport = memory();
    const extra: Plugin<LogContext> = { name: 'extra', version: '1.0.0', install() {} };
    const log = createLogger({
      transports: [transport],
      buffer: { flushInterval: 0 },
      plugins: [extra],
    });
    log.info('buffered');
    expect(transport.entries).toHaveLength(0);

    const direct: LogEntry = { level: 30, levelName: 'info', time: 0, msg: 'direct' };
    bufferEntry(contextOf(log), direct);
    await log.flush();
    expect(transport.entries.map((e) => e.msg)).toEqual(['buffered', 'direct']);
    await log.close();
  });

  it('buffers with the default size when a plugin removed bufferOptions.size', async () => {
    const transport = memory();
    const log = createLogger({ transports: [transport], buffer: { flushInterval: 0 } });
    contextOf(log).bufferOptions = {};
    log.info('kept');
    expect(transport.entries).toHaveLength(0);
    await log.close();
    expect(transport.entries).toHaveLength(1);
  });

  it('flush() copes with a buffer removed by a plugin', async () => {
    const transport = memory();
    const log = createLogger({ transports: [transport], buffer: { flushInterval: 0 } });
    contextOf(log).buffer = undefined as unknown as LogEntry[];
    await expect(log.flush()).resolves.toBeUndefined();
    await log.close();
  });
});

describe('redaction of objects with toJSON()', () => {
  it('redacts what toJSON() returns, since that is what transports serialize', () => {
    const transport = memory();
    const log = createLogger({ transports: [transport], redact: ['password'] });
    class User {
      #password = 'hunter2';
      toJSON() {
        return { name: 'u', password: this.#password };
      }
    }
    const safe = { toJSON: () => ({ a: 1 }) };
    log.info({ user: new User(), safe });
    expect(formatJson(transport.entries[0]!)).not.toContain('hunter2');
    expect(transport.entries[0]).toMatchObject({ user: { name: 'u', password: '[REDACTED]' } });
    expect(transport.entries[0]!.safe).toBe(safe);
  });

  it('falls back to own properties when toJSON() returns the object or throws', () => {
    const transport = memory();
    const log = createLogger({ transports: [transport], redact: ['password'] });
    const self = {
      password: 'a',
      toJSON() {
        return this;
      },
    };
    const broken = {
      password: 'b',
      toJSON() {
        throw new Error('no');
      },
    };
    log.info({ self, broken });
    expect(transport.entries[0]).toMatchObject({
      self: { password: '[REDACTED]' },
      broken: { password: '[REDACTED]' },
    });
  });
});

/**
 * Regression tests for the 1.1.1 fixes. Each block failed against 1.1.0.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { buildSync } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger } from '../../src/logger.js';
import { consoleTransport } from '../../src/transports/console.js';
import { fileTransport } from '../../src/transports/file.js';
import { redactPlugin } from '../../src/plugins/optional/redact.js';
import { sourcePlugin } from '../../src/plugins/optional/source.js';
import { correlationPlugin } from '../../src/plugins/optional/correlation.js';
import { bufferPlugin, flushBuffer, flushBufferSync } from '../../src/plugins/optional/buffer.js';
import { shouldUseColors } from '../../src/utils/env.js';
import { formatPretty } from '../../src/utils/format.js';
import type { LogContext, LogEntry, Transport } from '../../src/types.js';
import type { Plugin } from '@oxog/types';

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[/;

function memory(): Transport & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  return {
    name: 'memory',
    entries,
    write(entry) {
      entries.push(entry);
    },
  };
}

/** Capture what the console transport writes to stdout/stderr. */
function captureOutput(): { lines: () => string[]; restore: () => void } {
  const chunks: string[] = [];
  const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  const err = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  return {
    lines: () => chunks.join('').split('\n').filter(Boolean),
    restore: () => {
      out.mockRestore();
      err.mockRestore();
    },
  };
}

function withEnv(vars: Record<string, string | undefined>, fn: () => void): void {
  const saved: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    saved[key] = process.env[key];
    if (vars[key] === undefined) delete process.env[key];
    else process.env[key] = vars[key];
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(saved)) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  }
}

describe('format and colors (1.1.1)', () => {
  let output: ReturnType<typeof captureOutput>;
  beforeEach(() => {
    output = captureOutput();
  });
  afterEach(() => {
    output.restore();
  });

  it("format: 'json' writes JSON even with colors: true", () => {
    createLogger({ format: 'json', colors: true }).info('hi');
    const [line] = output.lines();
    expect(line).not.toMatch(ANSI);
    expect(JSON.parse(line!)).toMatchObject({ msg: 'hi', levelName: 'info' });
  });

  it("format: 'pretty' with colors: false writes a plain readable line", () => {
    createLogger({ format: 'pretty', colors: false }).info('hi');
    const [line] = output.lines();
    expect(line).not.toMatch(ANSI);
    expect(line).toMatch(/^\[\d\d:\d\d:\d\d\] INFO {2}hi$/);
  });

  it('default logger writes plain JSON when colors are not wanted (NO_COLOR / piped)', () => {
    withEnv({ FORCE_COLOR: undefined, NO_COLOR: '1' }, () => {
      createLogger().info('hi');
    });
    const [line] = output.lines();
    expect(line).not.toMatch(ANSI);
    expect(JSON.parse(line!)).toMatchObject({ msg: 'hi' });
  });

  it('default logger colors the line under FORCE_COLOR', () => {
    withEnv({ FORCE_COLOR: '1', NO_COLOR: '1' }, () => {
      createLogger().info('hi');
    });
    expect(output.lines()[0]).toMatch(ANSI);
  });

  it('shouldUseColors follows FORCE_COLOR, NO_COLOR, TERM=dumb and the TTY', () => {
    withEnv({ FORCE_COLOR: '0', NO_COLOR: undefined }, () => expect(shouldUseColors()).toBe(false));
    withEnv({ FORCE_COLOR: 'false', NO_COLOR: undefined }, () =>
      expect(shouldUseColors()).toBe(false)
    );
    withEnv({ FORCE_COLOR: '', NO_COLOR: '1' }, () => expect(shouldUseColors()).toBe(true));
    withEnv({ FORCE_COLOR: undefined, NO_COLOR: '' }, () => expect(shouldUseColors()).toBe(false));
    withEnv({ FORCE_COLOR: undefined, NO_COLOR: undefined, TERM: 'dumb' }, () =>
      expect(shouldUseColors()).toBe(false)
    );
    withEnv({ FORCE_COLOR: undefined, NO_COLOR: undefined, TERM: 'xterm', CI: 'true' }, () =>
      expect(shouldUseColors()).toBe(process.stdout.isTTY === true)
    );
  });

  it('consoleTransport format option overrides the colors-based default', () => {
    void consoleTransport({ format: 'json', colors: true }).write({
      level: 30,
      levelName: 'info',
      time: 0,
      msg: 'j',
    });
    void consoleTransport({ format: 'pretty', colors: false, timestamp: false }).write({
      level: 30,
      levelName: 'info',
      time: 0,
      msg: 'p',
    });
    const [json, pretty] = output.lines();
    expect(JSON.parse(json!)).toMatchObject({ msg: 'j' });
    expect(pretty).toBe('INFO  p');
  });
});

describe('redaction (1.1.1)', () => {
  it("redact: ['password'] masks the field in what transports receive", () => {
    const mem = memory();
    createLogger({ transports: [mem], redact: ['password'] }).info({ user: 'u', password: 's' });
    expect(mem.entries[0]).toMatchObject({ user: 'u', password: '[REDACTED]' });
  });

  it('masks a bare name at any depth, including inside arrays', () => {
    const mem = memory();
    createLogger({ transports: [mem], redact: ['token'] }).info({
      token: 'a',
      user: { token: 'b', profile: { token: 'c' } },
      sessions: [{ token: 'd' }, [{ token: 'e' }]],
    });
    expect(JSON.stringify(mem.entries[0])).not.toMatch(/"[abcde]"/);
    expect(mem.entries[0]).toMatchObject({
      token: '[REDACTED]',
      user: { token: '[REDACTED]', profile: { token: '[REDACTED]' } },
      sessions: [{ token: '[REDACTED]' }, [{ token: '[REDACTED]' }]],
    });
  });

  it('dotted paths are anchored at the root and look through arrays', () => {
    const mem = memory();
    createLogger({ transports: [mem], redact: ['user.token', 'items.secret'] }).info({
      user: { token: 't', id: 1 },
      other: { token: 'kept' },
      items: [{ secret: 'a', id: 1 }, { secret: 'b' }],
    });
    expect(mem.entries[0]).toMatchObject({
      user: { token: '[REDACTED]', id: 1 },
      other: { token: 'kept' },
      items: [{ secret: '[REDACTED]', id: 1 }, { secret: '[REDACTED]' }],
    });
  });

  it('supports *, [*], numeric indices and whole-array paths', () => {
    const mem = memory();
    createLogger({
      transports: [mem],
      redact: ['headers.*', 'list[*].key', 'pairs.1.v', 'cards', 'deep.*.pin'],
    }).info({
      headers: { authorization: 'x', cookie: 'y' },
      list: [{ key: 1 }, { key: 2 }],
      pairs: [{ v: 'first' }, { v: 'second' }],
      cards: ['4111', '4222'],
      deep: { a: { pin: 1 }, b: { pin: 2, ok: true } },
    });
    expect(mem.entries[0]).toMatchObject({
      headers: { authorization: '[REDACTED]', cookie: '[REDACTED]' },
      list: [{ key: '[REDACTED]' }, { key: '[REDACTED]' }],
      pairs: [{ v: 'first' }, { v: '[REDACTED]' }],
      cards: '[REDACTED]',
      deep: { a: { pin: '[REDACTED]' }, b: { pin: '[REDACTED]', ok: true } },
    });
  });

  it('redacts array elements addressed directly', () => {
    const mem = memory();
    createLogger({ transports: [mem], redact: ['codes.*', 'nested.0'] }).info({
      codes: ['a', 'b'],
      nested: [['x'], ['y']],
    });
    expect(mem.entries[0]).toMatchObject({
      codes: ['[REDACTED]', '[REDACTED]'],
      nested: ['[REDACTED]', ['y']],
    });
  });

  it('matches keys case-insensitively', () => {
    const mem = memory();
    createLogger({ transports: [mem], redact: ['authorization', 'User.Token'] }).info({
      Authorization: 'Bearer x',
      user: { TOKEN: 't' },
    });
    expect(mem.entries[0]).toMatchObject({
      Authorization: '[REDACTED]',
      user: { TOKEN: '[REDACTED]' },
    });
  });

  it('does not modify the caller objects', () => {
    const mem = memory();
    const data = { password: 's', nested: { password: 'n' }, list: [{ password: 'l' }] };
    createLogger({ transports: [mem], redact: ['password'] }).info(data);
    expect(data).toEqual({ password: 's', nested: { password: 'n' }, list: [{ password: 'l' }] });
    expect(mem.entries[0]!.nested).not.toBe(data.nested);
  });

  it('shares untouched subtrees instead of copying them', () => {
    const mem = memory();
    const untouched = { a: 1, list: [1, 2], when: new Date(0) };
    createLogger({ transports: [mem], redact: ['password'] }).info({ untouched, password: 'x' });
    expect(mem.entries[0]!.untouched).toBe(untouched);
  });

  it('never leaks through a reference back to a redacted ancestor', () => {
    const mem = memory();
    const data: Record<string, unknown> = { password: 's' };
    data.self = data;
    data.child = { parent: data };
    createLogger({ transports: [mem], redact: ['password'] }).info(data);
    const entry = mem.entries[0]!;
    expect(entry.password).toBe('[REDACTED]');
    expect((entry.self as Record<string, unknown>).password).toBe('[REDACTED]');
    expect((entry.self as Record<string, unknown>).self).toBe('[Circular]');
    const parent = (entry.child as Record<string, Record<string, unknown>>).parent!;
    expect(parent.password).toBe('[REDACTED]');
    expect(parent.child).toBe('[Circular]');
    expect(JSON.stringify(entry)).not.toContain('"s"');
  });

  it('never leaks through a cycle below an anchored path', () => {
    const mem = memory();
    const data: Record<string, unknown> = { user: { token: 't' } };
    (data.user as Record<string, unknown>).owner = data;
    createLogger({ transports: [mem], redact: ['user.token'] }).info(data);
    expect(JSON.stringify(mem.entries[0])).not.toContain('"t"');
  });

  it('redacts inside Errors, Maps and Sets in the payload', () => {
    const mem = memory();
    const error = Object.assign(new Error('boom'), { password: 'e' });
    createLogger({ transports: [mem], redact: ['password'] }).info({
      error,
      map: new Map<string, unknown>([
        ['password', 'm'],
        ['ok', 1],
      ]),
      set: new Set([{ password: 's' }]),
      untouchedMap: new Map([['ok', 1]]),
      untouchedSet: new Set([1]),
      bytes: new Uint8Array([1]),
    });
    const entry = mem.entries[0]!;
    expect(entry.error).toMatchObject({ name: 'Error', message: 'boom', password: '[REDACTED]' });
    expect((entry.map as Map<string, unknown>).get('password')).toBe('[REDACTED]');
    expect((entry.map as Map<string, unknown>).get('ok')).toBe(1);
    expect([...(entry.set as Set<Record<string, unknown>>)][0]!).toEqual({
      password: '[REDACTED]',
    });
    expect(error.password).toBe('e');
  });

  it('keeps entry metadata even when a path names it', () => {
    const mem = memory();
    createLogger({
      transports: [mem],
      redact: ['level', 'msg', 'time', 'levelName', 'meta.level'],
    }).info({ meta: { level: 'x' } }, 'hello');
    expect(mem.entries[0]).toMatchObject({
      level: 30,
      levelName: 'info',
      msg: 'hello',
      meta: { level: '[REDACTED]' },
    });
    expect(typeof mem.entries[0]!.time).toBe('number');
  });

  it('redacts bindings and child logger context', () => {
    const mem = memory();
    const log = createLogger({
      transports: [mem],
      redact: ['apiKey'],
      context: { apiKey: 'root' },
    });
    log.child({ db: { apiKey: 'child' } }).info('x');
    expect(mem.entries[0]).toMatchObject({ apiKey: '[REDACTED]', db: { apiKey: '[REDACTED]' } });
  });

  it("log events and the console output are redacted ('log' listeners included)", () => {
    const output = captureOutput();
    try {
      const seen: LogEntry[] = [];
      const log = createLogger({ colors: false, redact: ['password'] });
      log.on('log', (entry) => seen.push(entry));
      log.info({ password: 's' });
      expect(seen[0]!.password).toBe('[REDACTED]');
      expect(output.lines()[0]).toContain('"password":"[REDACTED]"');
      expect(output.lines()[0]).not.toContain('"s"');
    } finally {
      output.restore();
    }
  });

  it('redactPlugin({ paths, placeholder }) applies its paths and placeholder', () => {
    const mem = memory();
    createLogger({
      transports: [mem],
      redact: ['secret'],
      plugins: [redactPlugin({ paths: ['password'], placeholder: '***' })],
    }).info({ password: 'p', secret: 's' });
    expect(mem.entries[0]).toMatchObject({ password: '***', secret: '***' });
  });

  it('redactPlugin accepts an array of paths and works when added with use()', () => {
    const mem = memory();
    const log = createLogger({ transports: [mem] });
    log.info({ apiKey: 'before' });
    log.use(redactPlugin(['apiKey']));
    log.info({ apiKey: 'after' });
    expect(mem.entries.map((entry) => entry.apiKey)).toEqual(['before', '[REDACTED]']);
  });

  it('ignores empty and non-string paths', () => {
    const mem = memory();
    createLogger({ transports: [mem], redact: ['', '.', 42 as unknown as string] }).info({ a: 1 });
    expect(mem.entries[0]).toMatchObject({ a: 1 });
  });

  it('a file transport never writes the secret', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oxog-log-redact-'));
    try {
      const file = join(dir, 'app.log');
      const log = createLogger({
        transports: [fileTransport({ path: file })],
        redact: ['password'],
      });
      log.info({ password: 'hunter2' });
      log.error({ password: 'hunter3' }, 'sync path');
      await log.close();
      const text = readFileSync(file, 'utf8');
      expect(text).not.toContain('hunter');
      expect(text.match(/\[REDACTED\]/g)).toHaveLength(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('name, timestamp, source, correlation (1.1.1)', () => {
  it('includes name in entries when it is set, and not otherwise', () => {
    const named = memory();
    const unnamed = memory();
    createLogger({ name: 'api', transports: [named] })
      .child({ module: 'db' })
      .info('x');
    createLogger({ transports: [unnamed] }).info('x');
    expect(named.entries[0]).toMatchObject({ name: 'api', module: 'db' });
    expect(unnamed.entries[0]).not.toHaveProperty('name');
  });

  it('timestamp: false removes the time from console output', () => {
    const output = captureOutput();
    try {
      createLogger({ timestamp: false, colors: false }).info('json');
      createLogger({ timestamp: false, format: 'pretty', colors: false }).info('pretty');
      const [json, pretty] = output.lines();
      expect(JSON.parse(json!)).not.toHaveProperty('time');
      expect(pretty).toBe('INFO  pretty');
    } finally {
      output.restore();
    }
  });

  it('source: true adds the file and line of the logging call', () => {
    const mem = memory();
    const log = createLogger({ transports: [mem], source: true, level: 'debug' });
    const expectedLine =
      Number(new Error().stack!.split('\n')[1]!.match(/:(\d+):\d+\)?$/)![1]!) + 1;
    log.info('here');
    log.time('t');
    log.timeEnd('t');
    log.timeEnd('missing');
    const stop = log.startTimer('s');
    stop();
    log.child({}).warn('child');
    expect(mem.entries[0]).toMatchObject({ file: 'regressions-1.1.1.test.ts', line: expectedLine });
    expect(mem.entries[0]).not.toHaveProperty('column');
    for (const entry of mem.entries) {
      expect(entry.file).toBe('regressions-1.1.1.test.ts');
    }
    expect(mem.entries.map((entry) => entry.line)).toEqual([
      expectedLine,
      expectedLine + 2,
      expectedLine + 3,
      expectedLine + 5,
      expectedLine + 6,
    ]);
  });

  it('sourcePlugin honours includeColumn, includeFullPath and depth', () => {
    const mem = memory();
    const log = createLogger({
      transports: [mem],
      plugins: [sourcePlugin({ includeColumn: true, includeFullPath: true })],
    });
    log.info('x');
    expect(mem.entries[0]!.file).toMatch(/[\\/]tests[\\/]unit[\\/]regressions-1\.1\.1\.test\.ts$/);
    expect(typeof mem.entries[0]!.column).toBe('number');

    const wrapped = memory();
    const inner = createLogger({ transports: [wrapped], plugins: [sourcePlugin({ depth: 1 })] });
    const logVia = (msg: string): void => inner.info(msg);
    const callLine = Number(new Error().stack!.split('\n')[1]!.match(/:(\d+):\d+\)?$/)![1]!) + 1;
    logVia('wrapped');
    expect(wrapped.entries[0]).toMatchObject({ line: callLine });
  });

  it('omits the location when the stack is not available', () => {
    const mem = memory();
    const log = createLogger({ transports: [mem], source: true });
    const capture = Error.captureStackTrace;
    (Error as { captureStackTrace?: unknown }).captureStackTrace = undefined;
    try {
      log.info('x');
    } finally {
      Error.captureStackTrace = capture;
    }
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 0;
    try {
      log.info('y');
    } finally {
      Error.stackTraceLimit = limit;
    }
    expect(mem.entries[0]).not.toHaveProperty('file');
    expect(mem.entries[1]).toHaveProperty('file');
  });

  it("withCorrelation() uses the correlation plugin's prefix or generator, per logger", () => {
    const a = memory();
    const b = memory();
    const c = memory();
    createLogger({ transports: [a], plugins: [correlationPlugin({ prefix: 'req' })] })
      .withCorrelation()
      .info('x');
    createLogger({ transports: [b], plugins: [correlationPlugin({ generator: () => 'GEN-1' })] })
      .withCorrelation()
      .info('x');
    createLogger({ transports: [c] })
      .withCorrelation()
      .info('x');
    expect(a.entries[0]!.correlationId).toMatch(/^req_/);
    expect(b.entries[0]!.correlationId).toBe('GEN-1');
    expect(c.entries[0]!.correlationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
  });
});

describe('buffering (1.1.1)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('buffer option holds entries until size is reached', async () => {
    const mem = memory();
    const log = createLogger({ transports: [mem], buffer: { size: 3, flushInterval: 0 } });
    expect(log.hasPlugin('buffer')).toBe(true);
    log.info('a');
    log.info('b');
    expect(mem.entries).toHaveLength(0);
    log.info('c');
    expect(mem.entries.map((entry) => entry.msg)).toEqual(['a', 'b', 'c']);
    log.info('d');
    await log.flush();
    expect(mem.entries.map((entry) => entry.msg)).toEqual(['a', 'b', 'c', 'd']);
    await log.close();
  });

  it('flushes on the interval', async () => {
    vi.useFakeTimers();
    const mem = memory();
    const log = createLogger({
      transports: [mem],
      plugins: [bufferPlugin({ size: 100, flushInterval: 50 })],
    });
    log.info('a');
    expect(mem.entries).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(60);
    expect(mem.entries.map((entry) => entry.msg)).toEqual(['a']);
    await log.close();
  });

  it('error writes the buffer first, keeping call order', () => {
    const mem = memory();
    const log = createLogger({ transports: [mem], buffer: { size: 100, flushInterval: 0 } });
    log.info('a');
    log.child({ c: 1 }).info('b');
    log.error('c');
    expect(mem.entries.map((entry) => entry.msg)).toEqual(['a', 'b', 'c']);
  });

  it('close() writes what is still buffered', async () => {
    const mem = memory();
    const log = createLogger({ transports: [mem], buffer: { size: 100, flushInterval: 0 } });
    log.child({}).info('a');
    await log.close();
    expect(mem.entries.map((entry) => entry.msg)).toEqual(['a']);
    log.info('ignored after close');
    expect(mem.entries).toHaveLength(1);
  });

  it('a buffered entry that fails to write is reported by the logger that logged it', async () => {
    const failing: Transport = {
      name: 'failing',
      write: () => Promise.reject(new Error('down')),
    };
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const log = createLogger({ transports: [failing], buffer: { size: 100, flushInterval: 0 } });
      const child = log.child({});
      const rootErrors: string[] = [];
      const childErrors: string[] = [];
      log.on('error', ({ error }) => rootErrors.push(error.message));
      child.on('error', ({ error }) => childErrors.push(error.message));
      child.info('x');
      await log.flush();
      expect(childErrors).toEqual(['down']);
      expect(rootErrors).toEqual([]);
    } finally {
      stderr.mockRestore();
    }
  });

  it('the exported flushBuffer/flushBufferSync helpers go through the logger', async () => {
    const mem = memory();
    const log = createLogger({ transports: [mem], buffer: { size: 100, flushInterval: 0 } });
    const ctx = (log as unknown as { _getContext(): LogContext })._getContext();
    const flushed: number[] = [];
    log.on('flush', () => flushed.push(1));
    expect(await flushBuffer(ctx)).toEqual([]);
    expect(flushed).toEqual([]);
    log.info('a');
    expect((await flushBuffer(ctx)).map((entry) => entry.msg)).toEqual(['a']);
    expect(flushed).toEqual([1]);
    log.info('b');
    expect(flushBufferSync(ctx).map((entry) => entry.msg)).toEqual(['b']);
    expect(mem.entries.map((entry) => entry.msg)).toEqual(['a', 'b']);
  });

  it('writes pending entries when the process exits', () => {
    const mem = memory();
    const log = createLogger({ transports: [mem], buffer: { size: 100, flushInterval: 0 } });
    log.info('pending');
    process.emit('exit', 0);
    expect(mem.entries.map((entry) => entry.msg)).toEqual(['pending']);
  });

  it('does not keep the process alive', () => {
    const log = createLogger({ transports: [memory()], buffer: { size: 10, flushInterval: 1000 } });
    const ctx = (log as unknown as { _getContext(): LogContext })._getContext();
    expect((ctx.flushTimerId as unknown as { hasRef(): boolean }).hasRef()).toBe(false);
    void log.close();
  });

  it('stops buffering once the buffer plugin is removed', () => {
    const mem = memory();
    const log = createLogger({ transports: [mem], buffer: { size: 100, flushInterval: 0 } });
    log.info('a');
    log.unregister('buffer');
    log.info('b');
    expect(mem.entries.map((entry) => entry.msg)).toEqual(['a', 'b']);
  });
});

describe('kernel events (1.1.1)', () => {
  it("kernel.on('log') inside a plugin fires for every entry", async () => {
    const seen: string[] = [];
    const plugin: Plugin<LogContext> = {
      name: 'listener',
      version: '1.0.0',
      install(kernel) {
        kernel.on('log', (entry) => seen.push(`log:${(entry as LogEntry).msg}`));
        kernel.on('log:error', (entry) => seen.push(`error:${(entry as LogEntry).msg}`));
        kernel.on('flush', () => seen.push('flush'));
        kernel.on('close', () => seen.push('close'));
      },
    };
    const log = createLogger({ transports: [memory()], plugins: [plugin] });
    log.info('a');
    log.error('b');
    await log.close();
    expect(seen).toEqual(['log:a', 'log:b', 'error:b', 'flush', 'close']);
  });

  it("transport errors reach kernel.on('error')", async () => {
    const errors: string[] = [];
    const plugin: Plugin<LogContext> = {
      name: 'errors',
      version: '1.0.0',
      install(kernel) {
        kernel.on('error', (payload) => errors.push((payload as { transport: string }).transport));
      },
    };
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const log = createLogger({
        transports: [{ name: 'broken', write: () => Promise.reject(new Error('x')) }],
        plugins: [plugin],
      });
      log.info('a');
      await log.flush();
      expect(errors).toEqual(['broken']);
    } finally {
      stderr.mockRestore();
    }
  });
});

describe('pretty output shows every extra field (1.1.1)', () => {
  const entry: LogEntry = {
    level: 30,
    levelName: 'info',
    time: 0,
    msg: 'done',
    name: 'api',
    correlationId: 'cid-1',
    duration: 12,
    file: 'app.ts',
    line: 3,
    column: 7,
  };

  it('console transport (colored and plain)', () => {
    const output = captureOutput();
    try {
      void consoleTransport({ colors: true }).write(entry);
      void consoleTransport({ colors: false, format: 'pretty' }).write(entry);
    } finally {
      output.restore();
    }
    for (const line of output.lines()) {
      expect(line).toContain('cid-1');
      expect(line).toContain('"duration":12');
      expect(line).toContain('"name":"api"');
      expect(line).toContain('(app.ts:3:7)');
    }
  });

  it('formatPretty', () => {
    const line = formatPretty(entry);
    expect(line).toContain('"correlationId":"cid-1"');
    expect(line).toContain('"duration":12');
  });
});

describe('write order (1.1.1)', () => {
  it('error/fatal are still written synchronously when nothing is in flight', () => {
    const written: string[] = [];
    const transport: Transport = {
      name: 't',
      write: () => Promise.resolve(),
      writeSync: (entry) => {
        written.push(entry.msg);
      },
    };
    createLogger({ transports: [transport] }).error('now');
    expect(written).toEqual(['now']);
  });

  it('error/fatal are written immediately, even while earlier async writes are in flight', () => {
    const written: string[] = [];
    const slow: Transport = {
      name: 'slow',
      write: (entry) =>
        new Promise<void>((resolve) =>
          setTimeout(() => {
            written.push(entry.msg);
            resolve();
          }, 5)
        ),
      writeSync: (entry) => {
        written.push(entry.msg);
      },
    };
    const log = createLogger({ transports: [slow] });
    log.info('a');
    log.fatal('b');
    // Durable before the call returns; ordering is this transport's job.
    expect(written).toEqual(['b']);
  });

  it('sync levels use write() on transports without writeSync', () => {
    const written: string[] = [];
    const log = createLogger({
      transports: [{ name: 't', write: (entry) => void written.push(entry.msg) }],
    });
    log.error('now');
    expect(written).toEqual(['now']);
  });

  it('reports transports that throw synchronously', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      const log = createLogger({
        transports: [
          {
            name: 'throws',
            write: () => {
              throw new Error('w');
            },
            writeSync: () => {
              throw new Error('ws');
            },
          },
        ],
      });
      const errors: string[] = [];
      log.on('error', ({ error }) => errors.push(error.message));
      log.info('a');
      log.error('b');
      expect(errors).toEqual(['w', 'ws']);
    } finally {
      stderr.mockRestore();
    }
  });

  it('file transport keeps info/error lines in call order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'oxog-log-order-'));
    try {
      const file = join(dir, 'app.log');
      const errors: unknown[] = [];
      const log = createLogger({ transports: [fileTransport({ path: file })] });
      log.on('error', (payload) => errors.push(payload));
      log.info('a');
      log.error('b');
      log.info('c');
      log.warn('d');
      log.fatal('e');
      await log.close();
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      expect(lines.map((line) => (JSON.parse(line) as LogEntry).msg)).toEqual([
        'a',
        'b',
        'c',
        'd',
        'e',
      ]);
      // flush() used to fail with "writeStream.flush is not a function"
      expect(errors).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("info('a'); fatal('b'); process.exit(1) leaves both lines in the file, in order", () => {
    const dir = mkdtempSync(join(tmpdir(), 'oxog-log-exit-'));
    try {
      const file = join(dir, 'app.log');
      const script = join(dir, 'exit.mjs');
      // Bundle the current source so the child runs exactly this code.
      const bundle = join(dir, 'log.mjs');
      buildSync({
        entryPoints: [join(process.cwd(), 'src/index.ts')],
        bundle: true,
        platform: 'node',
        format: 'esm',
        outfile: bundle,
        logLevel: 'silent',
      });
      const loggerUrl = pathToFileURL(bundle).href;
      writeFileSync(
        script,
        [
          `import { createLogger, fileTransport } from ${JSON.stringify(loggerUrl)};`,
          `const log = createLogger({ transports: [fileTransport({ path: ${JSON.stringify(file)} })] });`,
          "log.info('a');",
          "log.warn('a2');",
          "log.fatal('b');",
          'process.exit(1);',
        ].join('\n')
      );
      const result = spawnSync(process.execPath, [script], {
        cwd: process.cwd(),
        encoding: 'utf8',
      });
      expect(result.status).toBe(1);
      const lines = readFileSync(file, 'utf8').trim().split('\n');
      expect(lines.map((line) => (JSON.parse(line) as LogEntry).msg)).toEqual(['a', 'a2', 'b']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

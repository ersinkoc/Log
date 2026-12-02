/**
 * Regression tests for the fixes after 1.2.0. Each block failed against 1.2.0.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { Writable } from 'node:stream';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger } from '../../src/logger.js';
import { fileTransport } from '../../src/transports/file.js';
import { streamTransport } from '../../src/transports/stream.js';
import { formatJson, safeStringify } from '../../src/utils/format.js';
import { stringifyWithRedaction } from '../../src/utils/redact.js';
import type { LogEntry, Transport } from '../../src/types.js';

const entry = (msg: string): LogEntry => ({ level: 30, levelName: 'info', time: 0, msg });

describe('file rotation only deletes its own rotated files', () => {
  let dir: string;
  const cwd = process.cwd();

  afterEach(() => {
    process.chdir(cwd);
    rmSync(dir, { recursive: true, force: true });
  });

  function oldFile(folder: string, name: string): void {
    const file = join(folder, name);
    writeFileSync(file, 'keep me');
    utimesSync(file, new Date(2000, 0, 1), new Date(2000, 0, 1));
  }

  async function rotate(file: string, extra: { compress?: boolean } = {}): Promise<void> {
    const transport = fileTransport({ path: file, maxSize: '10B', maxFiles: 1, ...extra });
    for (let i = 0; i < 4; i++) transport.writeSync!(entry(`line ${i}`));
    await transport.close!();
  }

  it('keeps unrelated files that share the base name', async () => {
    dir = mkdtempSync(join(tmpdir(), 'oxog-log-'));
    oldFile(dir, 'app-config.json');
    oldFile(dir, 'application.ts');
    oldFile(dir, 'other.txt');

    await rotate(join(dir, 'app.log'));

    const files = readdirSync(dir);
    expect(files).toEqual(
      expect.arrayContaining(['app-config.json', 'application.ts', 'other.txt', 'app.log'])
    );
    expect(files.filter((f) => /^app\.\d{4}-.+Z(-\d+)?\.log$/.test(f))).toHaveLength(1);
  });

  it('rotates a path without an extension next to the log, not into the cwd', async () => {
    dir = mkdtempSync(join(tmpdir(), 'oxog-log-'));
    const logs = join(dir, 'logs');
    mkdirSync(logs);
    oldFile(logs, 'notes.md');
    oldFile(logs, 'todo.txt');
    process.chdir(dir);

    await rotate(join(logs, 'app'));

    const files = readdirSync(logs);
    expect(files).toEqual(expect.arrayContaining(['notes.md', 'todo.txt', 'app']));
    expect(files.filter((f) => /^app\.\d{4}-.+Z(-\d+)?$/.test(f))).toHaveLength(1);
    expect(readdirSync(dir).filter((f) => f.startsWith('.'))).toEqual([]);
  });

  it('still prunes old compressed rotations of a name with regex characters', async () => {
    dir = mkdtempSync(join(tmpdir(), 'oxog-log-'));
    oldFile(dir, 'my+app(1).log.bak');
    oldFile(dir, 'my+app(1).2000-01-01T00-00-00-000Z.log.gz');

    await rotate(join(dir, 'my+app(1).log'), { compress: true });

    const files = readdirSync(dir);
    expect(files).toContain('my+app(1).log.bak');
    expect(files).not.toContain('my+app(1).2000-01-01T00-00-00-000Z.log.gz');
    expect(files.filter((f) => f.endsWith('.log.gz'))).toHaveLength(1);
  });
});

describe('cycles through Map, Set and Error serialize as [Circular]', () => {
  it('safeStringify and the logger handle self-references', () => {
    const map = new Map<string, unknown>([['a', 1]]);
    map.set('self', map);
    const set = new Set<unknown>([1]);
    set.add(set);
    const err = new Error('boom') as Error & { self?: unknown };
    err.self = err;

    expect(safeStringify(map)).toBe('{"a":1,"self":"[Circular]"}');
    expect(safeStringify(set)).toBe('[1,"[Circular]"]');
    expect(JSON.parse(safeStringify(err)).self).toBe('[Circular]');

    const lines: string[] = [];
    const memory: Transport = { name: 'memory', write: (e) => void lines.push(formatJson(e)) };
    createLogger({ transports: [memory] }).info({ map, set, err }, 'cycles');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!).map.self).toBe('[Circular]');
  });

  it('a Map referenced twice without a cycle is written in full', () => {
    const shared = new Map([['k', 1]]);
    expect(safeStringify({ a: shared, b: shared })).toBe('{"a":{"k":1},"b":{"k":1}}');
    expect(stringifyWithRedaction({ a: shared, b: shared }, ['x'])).toBe(
      '{"a":{"k":1},"b":{"k":1}}'
    );
  });

  it('stringifyWithRedaction handles self-referencing Map and Set', () => {
    const map = new Map<string, unknown>([['password', 'p']]);
    map.set('self', map);
    const set = new Set<unknown>([1]);
    set.add(set);
    expect(stringifyWithRedaction({ map }, ['password'])).toBe(
      '{"map":{"password":"[REDACTED]","self":"[Circular]"}}'
    );
    expect(stringifyWithRedaction({ set }, ['password'])).toBe('{"set":[1,"[Circular]"]}');
  });
});

describe('streamTransport stream errors', () => {
  const failing = (): Writable =>
    new Writable({
      write(_chunk, _encoding, callback) {
        callback(new Error('EPIPE'));
      },
    });

  it('reports a failed write instead of throwing an uncaught error, and close() settles', async () => {
    const saved = process.listeners('uncaughtException');
    process.removeAllListeners('uncaughtException');
    const uncaught: Error[] = [];
    process.on('uncaughtException', (error) => uncaught.push(error));
    try {
      const transport = streamTransport({ stream: failing() });
      await expect(transport.write(entry('a'))).rejects.toThrow(/EPIPE/);
      await expect(transport.write(entry('b'))).rejects.toThrow(/EPIPE/);
      await expect(transport.close!()).rejects.toThrow(/EPIPE/);
    } finally {
      process.removeAllListeners('uncaughtException');
      for (const listener of saved) process.on('uncaughtException', listener);
    }
    expect(uncaught).toEqual([]);
  });

  it('close() resolves for a stream its owner already ended', async () => {
    const stream = new Writable({
      write(_chunk, _encoding, callback) {
        callback();
      },
    });
    const transport = streamTransport({ stream });
    await transport.write(entry('a'));
    stream.end();
    await new Promise((resolve) => stream.once('finish', resolve));
    await expect(transport.close!()).resolves.toBeUndefined();
  });
});

/**
 * Regression tests for the fixes after 1.2.1. Each block failed against 1.2.1.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { vi } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger } from '../../src/logger.js';
import { fileTransport } from '../../src/transports/file.js';
import { formatJson, formatPretty } from '../../src/utils/format.js';
import { consoleTransport } from '../../src/transports/console.js';
import type { LogEntry, Transport } from '../../src/types.js';

describe('logger.error(err) keeps the error details', () => {
  it('writes code, custom fields and the cause', () => {
    const lines: Record<string, Record<string, unknown>>[] = [];
    const memory: Transport = {
      name: 'memory',
      write: (e) =>
        void lines.push(JSON.parse(formatJson(e)) as Record<string, Record<string, unknown>>),
    };
    const inner = new Error('inner') as Error & { code?: string };
    inner.code = 'EINNER';
    const err = new Error('outer', { cause: inner }) as Error & {
      code?: string;
      requestId?: string;
    };
    err.code = 'EOUTER';
    err.requestId = 'r1';

    createLogger({ transports: [memory] }).error(err);

    expect(lines[0]!.err).toMatchObject({ code: 'EOUTER', requestId: 'r1' });
    expect(lines[0]!.err!.cause).toMatchObject({ message: 'inner', code: 'EINNER' });
  });
});

describe('file rotation within one millisecond', () => {
  let dir: string;
  afterEach(() => {
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps every rotated file', async () => {
    dir = mkdtempSync(join(tmpdir(), 'oxog-log-'));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const transport = fileTransport({ path: join(dir, 'app.log'), maxSize: '10B', maxFiles: 10 });
    const entry = (i: number): LogEntry => ({
      level: 30,
      levelName: 'info',
      time: 0,
      msg: `line ${i}`,
    });
    for (let i = 0; i < 4; i++) transport.writeSync!(entry(i));
    await transport.close!();

    const files = readdirSync(dir).sort();
    expect(files).toEqual([
      'app.2026-01-01T00-00-00-000Z-1.log',
      'app.2026-01-01T00-00-00-000Z-2.log',
      'app.2026-01-01T00-00-00-000Z.log',
      'app.log',
    ]);
    const all = files.map((f) => readFileSync(join(dir, f), 'utf8')).join('');
    for (let i = 0; i < 4; i++) expect(all).toContain(`"line ${i}"`);
  });
});

describe('pretty output shows the error code and cause chain', () => {
  const entry: LogEntry = {
    level: 50,
    levelName: 'error',
    time: 0,
    msg: 'failed',
    err: {
      name: 'Error',
      message: 'outer',
      stack: 'Error: outer\n    at a.js:1',
      code: 'EOUTER',
      cause: { name: 'TypeError', message: 'inner', code: 'EINNER', cause: 'socket hang up' },
    },
  };
  const expected =
    'Error: outer\n    at a.js:1\ncode: EOUTER\nCaused by: TypeError: inner [EINNER]\nCaused by: socket hang up';

  it('formatPretty()', () => {
    expect(formatPretty(entry, undefined, { timestamp: false })).toBe(`ERROR failed \n${expected}`);
  });

  it('consoleTransport({ format: "pretty" })', () => {
    const written: string[] = [];
    const spy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    try {
      void consoleTransport({ format: 'pretty', colors: false, timestamp: false }).write(entry);
    } finally {
      spy.mockRestore();
    }
    expect(written.join('')).toContain(expected);
  });
});

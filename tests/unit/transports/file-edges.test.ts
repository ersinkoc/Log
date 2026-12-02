/**
 * fileTransport paths outside the happy path: how Node built-ins are loaded
 * (CommonJS require, process.getBuiltinModule, dynamic import), write failures,
 * time-based rotation and a log file removed while open.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileTransport } from '../../../src/transports/file.js';
import { TransportError } from '../../../src/errors.js';
import type { LogEntry } from '../../../src/types.js';

const nodeRequire = createRequire(import.meta.url);
const entry = (msg: string): LogEntry => ({ level: 30, levelName: 'info', time: 0, msg });

type BuiltinLoader = ((id: string) => unknown) | undefined;
const processWithBuiltins = process as unknown as { getBuiltinModule: BuiltinLoader };
const originalGetBuiltinModule = processWithBuiltins.getBuiltinModule;

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxog-log-file-'));
});

afterEach(() => {
  processWithBuiltins.getBuiltinModule = originalGetBuiltinModule;
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.doUnmock('fs');
  fs.rmSync(dir, { recursive: true, force: true });
});

function read(file: string): string {
  return fs.readFileSync(file, 'utf8');
}

async function rotateTwice(file: string): Promise<void> {
  const transport = fileTransport({ path: file, maxSize: '10B', compress: true });
  transport.writeSync!(entry('first'));
  transport.writeSync!(entry('second'));
  await transport.close!();
}

describe('loading Node built-ins', () => {
  it('uses CommonJS require, and keeps rotated files uncompressed without zlib', async () => {
    vi.stubGlobal('require', (id: string) => {
      if (id === 'zlib') throw new Error('no zlib');
      return nodeRequire(id) as unknown;
    });
    processWithBuiltins.getBuiltinModule = undefined;
    const file = path.join(dir, 'cjs.log');

    await rotateTwice(file);

    const files = fs.readdirSync(dir);
    expect(files.filter((f) => f.endsWith('.gz'))).toEqual([]);
    expect(files.filter((f) => /^cjs\..+Z\.log$/.test(f))).toHaveLength(1);
    expect(read(file)).toContain('"second"');
  });

  it('uses process.getBuiltinModule, and keeps rotated files uncompressed without zlib', async () => {
    const getBuiltin = originalGetBuiltinModule!;
    processWithBuiltins.getBuiltinModule = (id) => {
      if (id === 'zlib') throw new Error('no zlib');
      return getBuiltin(id);
    };
    const file = path.join(dir, 'builtin.log');

    await rotateTwice(file);

    expect(fs.readdirSync(dir).filter((f) => f.endsWith('.gz'))).toEqual([]);
  });

  it('falls back to dynamic import for async writes and to stderr for sync writes', async () => {
    processWithBuiltins.getBuiltinModule = undefined;
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const file = path.join(dir, 'esm.log');
    const transport = fileTransport({ path: file, compress: true });

    transport.writeSync!(entry('sync'));
    expect(String(stderr.mock.calls[0]![0])).toContain('sync write unavailable');

    await transport.write(entry('async'));
    const pending = transport.write(entry('flushed'));
    await transport.flush!();
    await pending;
    void transport.write(entry('closed'));
    await transport.close!();

    expect(
      read(file)
        .split('\n')
        .filter(Boolean)
        .map((l) => (JSON.parse(l) as LogEntry).msg)
    ).toEqual(['async', 'flushed', 'closed']);
  });

  it('loads fs and path by dynamic import without zlib when not compressing', async () => {
    processWithBuiltins.getBuiltinModule = undefined;
    const file = path.join(dir, 'plain.log');
    const transport = fileTransport({ path: file });
    await transport.write(entry('plain'));
    await transport.close!();
    expect(read(file)).toContain('"plain"');
  });

  it('rejects pending writes when the modules cannot be loaded', async () => {
    processWithBuiltins.getBuiltinModule = undefined;
    vi.doMock('fs', () => {
      throw new Error('fs unavailable');
    });
    const transport = fileTransport({ path: path.join(dir, 'never.log') });

    await expect(transport.write(entry('lost'))).rejects.toThrow(
      /Failed to load file system modules/
    );
  });
});

describe('write failures', () => {
  it('rejects async writes and throws on sync writes when the file cannot be opened', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const transport = fileTransport({ path: dir }); // a directory, not a file

    await expect(transport.write(entry('a'))).rejects.toThrow(/Failed to write to file/);
    expect(() => transport.writeSync!(entry('b'))).toThrow(TransportError);
    expect(String(stderr.mock.calls.at(-1)![0])).toContain('"b"');
    await expect(transport.close!()).resolves.toBeUndefined();
  });

  it('describes a non-Error thrown by fs', async () => {
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const realFs = nodeRequire('fs') as typeof fs;
    const brokenFs = {
      ...realFs,
      writeSync: () => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- a non-Error throw is the case under test
        throw 'disk gone';
      },
    };
    vi.stubGlobal('require', (id: string) =>
      id === 'fs' ? brokenFs : (nodeRequire(id) as unknown)
    );
    const transport = fileTransport({ path: path.join(dir, 'broken.log') });

    await expect(transport.write(entry('a'))).rejects.toThrow('Failed to write to file: disk gone');
    expect(() => transport.writeSync!(entry('b'))).toThrow(
      'Failed to write sync to file: disk gone'
    );
    await transport.close!();
  });
});

describe('rotation', () => {
  it('rotates by time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const file = path.join(dir, 'timed.log');
    const transport = fileTransport({ path: file, rotate: '1s' });

    transport.writeSync!(entry('before'));
    vi.setSystemTime(new Date('2026-01-01T00:00:02.000Z'));
    transport.writeSync!(entry('after'));
    await transport.close!();

    expect(read(file)).not.toContain('"before"');
    expect(read(path.join(dir, 'timed.2026-01-01T00-00-02-000Z.log'))).toContain('"before"');
  });

  it('starts a new file when the log file was removed while open', async () => {
    const file = path.join(dir, 'removed.log');
    const transport = fileTransport({ path: file, maxSize: '10B' });

    transport.writeSync!(entry('gone'));
    fs.unlinkSync(file);
    transport.writeSync!(entry('fresh'));
    await transport.flush!();
    await transport.close!();

    expect(fs.readdirSync(dir)).toEqual(['removed.log']);
    expect(read(file)).toContain('"fresh"');
  });
});

/**
 * Behaviour outside Node.js (isNode() false) and with a caller location that has
 * no full path. Both are module-level facts, so they are mocked here.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import type * as EnvModule from '../../src/utils/env.js';
import type * as SourceModule from '../../src/utils/source.js';

const env = vi.hoisted(() => ({ node: true }));
const location = vi.hoisted((): { value: unknown } => ({ value: undefined }));

vi.mock('../../src/utils/env.js', async (importOriginal) => {
  const original = await importOriginal<typeof EnvModule>();
  return { ...original, isNode: () => env.node };
});

vi.mock('../../src/utils/source.js', async (importOriginal) => {
  const original = await importOriginal<typeof SourceModule>();
  return {
    ...original,
    captureCallerLocation: (...args: Parameters<typeof original.captureCallerLocation>) =>
      location.value === undefined ? original.captureCallerLocation(...args) : location.value,
  };
});

import { createLogger } from '../../src/logger.js';
import { fileTransport } from '../../src/transports/file.js';
import { streamTransport } from '../../src/transports/stream.js';
import { sourcePlugin } from '../../src/plugins/optional/source.js';
import { EnvironmentError } from '../../src/errors.js';
import type { LogEntry, Transport } from '../../src/types.js';

afterEach(() => {
  env.node = true;
  location.value = undefined;
  vi.restoreAllMocks();
});

describe('outside Node.js', () => {
  it('file and stream transports refuse to start', () => {
    env.node = false;
    expect(() => fileTransport({ path: 'x.log' })).toThrow(EnvironmentError);
    expect(() => streamTransport({ stream: process.stdout })).toThrow(EnvironmentError);
  });

  it('uses browser transports, skips the exit hook and does not write to stderr', async () => {
    env.node = false;
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const onProcess = vi.spyOn(process, 'on');
    const seen: string[] = [];
    const browserOnly: Transport = {
      name: 'browser-only',
      supports: (where) => where === 'browser',
      write(entry: LogEntry) {
        seen.push(entry.msg);
        throw new Error('write failed');
      },
    };
    const log = createLogger({
      transports: [browserOnly],
      buffer: { size: 1000, flushInterval: 0 },
    });
    const errors: string[] = [];
    log.on('error', ({ error }) => errors.push(error.message));

    log.info('hello');
    await log.flush();

    expect(seen).toEqual(['hello']);
    expect(errors).toEqual(['write failed']);
    expect(stderr).not.toHaveBeenCalled();
    expect(onProcess).not.toHaveBeenCalledWith('exit', expect.any(Function));
    await log.close();
  });
});

describe('source location', () => {
  it('falls back to the file name when the location has no full path', () => {
    location.value = { file: 'app.ts', line: 7 };
    const entries: LogEntry[] = [];
    const log = createLogger({
      transports: [{ name: 'memory', write: (entry) => void entries.push(entry) }],
      plugins: [sourcePlugin({ includeFullPath: true })],
    });
    log.info('x');
    expect(entries[0]).toMatchObject({ file: 'app.ts', line: 7 });
  });
});

/**
 * @oxog/log - File Transport
 *
 * Output logs to files with optional rotation.
 * Node.js only.
 *
 * @packageDocumentation
 */

import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import type * as ZlibModule from 'zlib';
import type { Transport, LogEntry, FileTransportOptions } from '../types.js';
import { formatJson } from '../utils/format.js';
import { isNode } from '../utils/env.js';
import { parseSize, parseRotation } from '../constants.js';
import { TransportError, EnvironmentError } from '../errors.js';

/**
 * Resolve `fs`/`path` synchronously.
 *
 * This package is pure ESM ("type": "module"), so `require` is not defined and
 * the previously used `require('fs')` threw a ReferenceError that a bare
 * `catch {}` swallowed, sending every sync write to stderr. This helper keeps
 * the built-ins lazy (file.ts is re-exported from the browser entry point, so a
 * static `import 'fs'` would break browser bundling) while still working
 * synchronously.
 */
function loadNodeModulesSync(): {
  fs: typeof FsModule;
  path: typeof PathModule;
  zlib: typeof ZlibModule | null;
} | null {
  // CJS build: `require` is in scope.
  const req = (globalThis as { require?: (id: string) => unknown }).require;
  if (typeof req === 'function') {
    const resolve = req;
    return {
      fs: resolve('fs') as typeof FsModule,
      path: resolve('path') as typeof PathModule,
      zlib: (() => {
        try {
          return resolve('zlib') as typeof ZlibModule;
        } catch {
          return null;
        }
      })(),
    };
  }

  // ESM on Node >= 22 exposes built-ins synchronously.
  const getBuiltinModule = (
    process as unknown as { getBuiltinModule?: (id: string) => unknown }
  ).getBuiltinModule;
  if (typeof getBuiltinModule === 'function') {
    return {
      fs: getBuiltinModule('fs') as typeof FsModule,
      path: getBuiltinModule('path') as typeof PathModule,
      zlib: (() => {
        try {
          return getBuiltinModule('zlib') as typeof ZlibModule;
        } catch {
          return null;
        }
      })(),
    };
  }

  return null;
}

/** A TransportError naming the cause, which may be any thrown value. */
function fileError(message: string, err: unknown): TransportError {
  const cause = err instanceof Error ? err : undefined;
  return new TransportError(`${message}: ${cause ? cause.message : String(err)}`, 'file', cause);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Create a file transport.
 *
 * @example
 * ```typescript
 * import { fileTransport } from '@oxog/log/transports';
 *
 * const transport = fileTransport({
 *   path: './logs/app.log',
 *   rotate: '1d',
 *   maxSize: '10MB',
 *   maxFiles: 7,
 * });
 * ```
 */
export function fileTransport(options: FileTransportOptions): Transport {
  if (!isNode()) {
    throw new EnvironmentError('File transport is only available in Node.js', 'node');
  }

  const {
    path: filePath,
    rotate,
    maxSize,
    maxFiles = 5,
    compress = false,
  } = options;

  // Parse size and rotation settings
  const maxSizeBytes = maxSize ? parseSize(maxSize) : undefined;
  const rotationMs = rotate ? parseRotation(rotate) : undefined;

  // Node.js built-ins: loaded synchronously where possible (CJS, Node >= 20.16
  // / 22.3 ESM), otherwise by dynamic import before the first write.
  let fs: typeof FsModule | null = null;
  let path: typeof PathModule | null = null;
  let zlib: typeof ZlibModule | null = null;

  // File state
  let fd: number | null = null;
  let currentSize = 0;
  let lastRotation = Date.now();

  // Lines accepted by write() and not yet written to the file. They are
  // written together, synchronously, on the next microtask, or right away by
  // writeSync(), which therefore keeps error/fatal lines after the lines logged
  // before them and durable across an immediate process.exit().
  interface PendingLine {
    line: string;
    resolve: () => void;
    reject: (error: Error) => void;
  }
  let pending: PendingLine[] = [];
  let drainScheduled = false;

  function loadSync(): boolean {
    if (!fs) {
      const loaded = loadNodeModulesSync();
      if (loaded) {
        fs = loaded.fs;
        path = loaded.path;
        zlib = zlib ?? loaded.zlib;
      }
    }
    return fs !== null && path !== null;
  }

  async function loadAsync(): Promise<void> {
    if (loadSync()) return;
    fs = await import('fs');
    path = await import('path');
    if (compress) {
      zlib = await import('zlib');
    }
  }

  function openFile(): number {
    if (fd === null) {
      const dir = path!.dirname(filePath);
      if (!fs!.existsSync(dir)) {
        fs!.mkdirSync(dir, { recursive: true });
      }
      if (fs!.existsSync(filePath)) {
        currentSize = fs!.statSync(filePath).size;
      }
      fd = fs!.openSync(filePath, 'a');
    }
    return fd;
  }

  function closeFile(): void {
    if (fd !== null) {
      const open = fd;
      fd = null;
      fs!.closeSync(open);
    }
  }

  // Check if rotation is needed
  function shouldRotate(): boolean {
    // Size-based rotation
    if (maxSizeBytes && currentSize >= maxSizeBytes) {
      return true;
    }

    // Time-based rotation
    if (rotationMs && Date.now() - lastRotation >= rotationMs) {
      return true;
    }

    return false;
  }

  function rotateNow(): void {
    closeFile();

    if (fs!.existsSync(filePath)) {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const ext = path!.extname(filePath);
      // slice(0, -0) would be '' for a path without an extension.
      const base = ext ? filePath.slice(0, -ext.length) : filePath;
      // Two rotations in the same millisecond would get the same name, and the
      // rename would overwrite the first rotated file: add a counter instead.
      let rotatedPath = `${base}.${timestamp}${ext}`;
      for (let n = 1; fs!.existsSync(rotatedPath) || fs!.existsSync(`${rotatedPath}.gz`); n++) {
        rotatedPath = `${base}.${timestamp}-${n}${ext}`;
      }

      fs!.renameSync(filePath, rotatedPath);

      if (compress) {
        try {
          const zlibSync = zlib ?? loadNodeModulesSync()?.zlib;
          if (zlibSync) {
            const data = fs!.readFileSync(rotatedPath);
            fs!.writeFileSync(`${rotatedPath}.gz`, zlibSync.gzipSync(data));
            fs!.unlinkSync(rotatedPath);
          }
        } catch {
          // Compression is best effort; keep the uncompressed rotated file.
        }
      }

      cleanupOldFiles();
    }

    currentSize = 0;
    lastRotation = Date.now();
  }

  // Remove rotated files beyond maxFiles. Only names this transport produces
  // (`<base>.<timestamp>[-<n>]<ext>`, optionally `.gz`) are candidates, so other files
  // in the directory that merely share the prefix are never deleted.
  function cleanupOldFiles(): void {
    const dir = path!.dirname(filePath);
    const baseName = path!.basename(filePath);
    const ext = path!.extname(filePath);
    const prefix = ext ? baseName.slice(0, -ext.length) : baseName;
    const rotatedName = new RegExp(
      `^${escapeRegExp(prefix)}\\.\\d{4}-\\d{2}-\\d{2}T\\d{2}-\\d{2}-\\d{2}-\\d{3}Z(?:-\\d+)?${escapeRegExp(ext)}(?:\\.gz)?$`
    );

    const files = fs!
      .readdirSync(dir)
      .filter((f) => rotatedName.test(f))
      .map((f) => ({
        name: f,
        path: path!.join(dir, f),
        mtime: fs!.statSync(path!.join(dir, f)).mtime.getTime(),
      }))
      .sort((a, b) => b.mtime - a.mtime);

    while (files.length > maxFiles) {
      const file = files.pop()!;
      fs!.unlinkSync(file.path);
    }
  }

  // Append lines to the file, rotating between lines when due.
  function appendLines(lines: string[]): void {
    let chunk = '';
    const writeChunk = (): void => {
      if (chunk) {
        fs!.writeSync(openFile(), chunk);
        chunk = '';
      }
    };

    openFile();
    for (const line of lines) {
      if (shouldRotate()) {
        writeChunk();
        rotateNow();
        openFile();
      }
      chunk += line;
      // Counted before it is written, so the size check for the next line sees it.
      currentSize += Buffer.byteLength(line, 'utf8');
    }
    writeChunk();
  }

  // Write every pending line now (requires fs to be loaded).
  function drainPending(): void {
    if (pending.length === 0) return;
    const batch = pending;
    pending = [];
    try {
      appendLines(batch.map((item) => item.line));
    } catch (err) {
      const error = fileError('Failed to write to file', err);
      for (const item of batch) item.reject(error);
      return;
    }
    for (const item of batch) item.resolve();
  }

  function scheduleDrain(): void {
    if (drainScheduled) return;
    drainScheduled = true;
    queueMicrotask(() => {
      drainScheduled = false;
      if (loadSync()) {
        drainPending();
        return;
      }
      loadAsync().then(drainPending, (err: unknown) => {
        const batch = pending;
        pending = [];
        const error = fileError('Failed to load file system modules', err);
        for (const item of batch) item.reject(error);
      });
    });
  }

  return {
    name: 'file',

    write(entry: LogEntry): Promise<void> {
      const line = formatJson(entry) + '\n';
      return new Promise<void>((resolve, reject) => {
        pending.push({ line, resolve, reject });
        scheduleDrain();
      });
    },

    writeSync(entry: LogEntry): void {
      // Sync writes are used for error/fatal levels, where losing the log file
      // destination is worse than losing a little performance.
      if (!loadSync()) {
        // No synchronous way to reach fs (Node < 20.16 running the ESM build).
        // Fall back to stderr rather than losing the entry, but make the loss
        // visible. Lines still pending are written later, so the order in the
        // file is best effort in this case.
        process.stderr.write(`[file] sync write unavailable, entry sent to stderr: ${formatJson(entry)}\n`);
        return;
      }

      // Lines logged earlier come first.
      drainPending();

      const line = formatJson(entry) + '\n';
      try {
        appendLines([line]);
      } catch (err) {
        // If sync write fails, write to stderr as fallback
        process.stderr.write(line);
        throw fileError('Failed to write sync to file', err);
      }
    },

    async flush(): Promise<void> {
      if (pending.length === 0) return;
      await loadAsync();
      drainPending();
    },

    async close(): Promise<void> {
      if (pending.length > 0) {
        await loadAsync();
        drainPending();
      }
      if (fs) closeFile();
    },

    supports(env: 'node' | 'browser'): boolean {
      return env === 'node';
    },
  };
}

export default fileTransport;

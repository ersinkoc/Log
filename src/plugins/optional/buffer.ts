/**
 * @oxog/log - Buffer Plugin
 *
 * Provides async buffering for log entries.
 *
 * @packageDocumentation
 */

import type { Plugin } from '@oxog/types';
import type { LogContext, LogEntry, BufferOptions } from '../../types.js';
import { DEFAULT_BUFFER_OPTIONS } from '../../constants.js';
import { bufferHooks } from '../../internal/registry.js';

/**
 * Buffer plugin for async log buffering.
 *
 * This plugin (also installed by the logger's `buffer` option):
 * - Buffers log entries for batch processing
 * - Flushes when `size` entries are buffered, every `flushInterval` ms, on
 *   `flush()` / `close()`, and at process exit
 * - Sync levels (error/fatal by default) flush the buffer first and are then
 *   written immediately, so call order is kept
 *
 * @example
 * ```typescript
 * import { bufferPlugin } from '@oxog/log/plugins';
 *
 * logger.use(bufferPlugin({
 *   size: 100,
 *   flushInterval: 1000
 * }));
 * ```
 */
export function bufferPlugin(options: BufferOptions = {}): Plugin<LogContext> {
  let context: LogContext | undefined;
  return {
    name: 'buffer',
    version: '1.0.0',

    install(kernel) {
      const ctx = kernel.getContext();
      context = ctx;

      // Initialize buffer
      ctx.buffer = [];
      ctx.bufferOptions = {
        size: options.size ?? DEFAULT_BUFFER_OPTIONS.size,
        flushInterval: options.flushInterval ?? DEFAULT_BUFFER_OPTIONS.flushInterval,
      };

      // Start flush interval
      const flushInterval = ctx.bufferOptions.flushInterval ?? DEFAULT_BUFFER_OPTIONS.flushInterval;
      if (flushInterval > 0) {
        ctx.flushTimerId = setInterval(() => {
          flushBuffer(ctx).catch(() => {
            // Silently ignore flush errors in interval
          });
        }, flushInterval);
        // The timer must not keep the process alive; pending entries are
        // flushed at exit by the logger.
        (ctx.flushTimerId as { unref?: () => void }).unref?.();
      }
    },

    onDestroy() {
      // Flushing is handled by logger.close(); an unregistered buffer must not
      // leave its flush timer running.
      if (context) stopFlushInterval(context);
      return Promise.resolve();
    },
  };
}

/**
 * Add an entry to the buffer.
 * Returns true if buffer was flushed.
 */
export function bufferEntry(ctx: LogContext, entry: LogEntry): boolean {
  ctx.buffer.push(entry);

  // Check if buffer is full
  if (ctx.buffer.length >= (ctx.bufferOptions.size ?? DEFAULT_BUFFER_OPTIONS.size)) {
    // Flush synchronously to avoid overflow
    flushBufferSync(ctx);
    return true;
  }

  return false;
}

/**
 * Flush the buffer asynchronously.
 */
export async function flushBuffer(ctx: LogContext): Promise<LogEntry[]> {
  // A logger owns this buffer: let it write the entries so they stay in order
  // with everything else it writes.
  const hooks = bufferHooks.get(ctx);
  if (hooks) {
    const entries = await hooks.flush();
    if (entries.length > 0) ctx.emitter.emit('flush', undefined);
    return entries;
  }

  if (ctx.buffer.length === 0) {
    return [];
  }

  // Swap buffer
  const entries = ctx.buffer;
  ctx.buffer = [];

  // Write all entries to transports
  await Promise.all(
    entries.flatMap((entry) =>
      ctx.transports.map((transport) =>
        Promise.resolve(transport.write(entry)).catch((err) => {
          // Emit transport error instead of silently ignoring
          const error = err instanceof Error ? err : new Error(String(err));
          ctx.emitter.emit('error', { transport: transport.name, error, entry });
        })
      )
    )
  );

  // Emit flush event
  ctx.emitter.emit('flush', undefined);

  return entries;
}

/**
 * Flush the buffer synchronously.
 */
export function flushBufferSync(ctx: LogContext): LogEntry[] {
  const hooks = bufferHooks.get(ctx);
  if (hooks) return hooks.flushSync();

  if (ctx.buffer.length === 0) {
    return [];
  }

  // Swap buffer
  const entries = ctx.buffer;
  ctx.buffer = [];

  // Write all entries to transports
  for (const entry of entries) {
    for (const transport of ctx.transports) {
      try {
        // Prefer writeSync if available for truly synchronous flushing
        if (transport.writeSync) {
          transport.writeSync(entry);
        } else {
          // The async branch still returns a promise. It must be handled here:
          // an ignored rejection from a failing transport becomes an unhandled
          // rejection, which terminates the process on Node 15+.
          const result = transport.write(entry);
          if (result instanceof Promise) {
            result.catch((err) => {
              const error = err instanceof Error ? err : new Error(String(err));
              ctx.emitter.emit('error', { transport: transport.name, error, entry });
            });
          }
        }
      } catch (err) {
        // Emit transport error
        const error = err instanceof Error ? err : new Error(String(err));
        ctx.emitter.emit('error', { transport: transport.name, error, entry });
      }
    }
  }

  return entries;
}

/**
 * Get the current buffer size.
 */
export function getBufferSize(ctx: LogContext): number {
  return ctx.buffer.length;
}

/**
 * Clear the buffer without flushing.
 */
export function clearBuffer(ctx: LogContext): LogEntry[] {
  const entries = ctx.buffer;
  ctx.buffer = [];
  return entries;
}

/**
 * Stop the flush interval timer.
 */
export function stopFlushInterval(ctx: LogContext): void {
  if (ctx.flushTimerId) {
    clearInterval(ctx.flushTimerId);
    ctx.flushTimerId = undefined;
  }
}

export default bufferPlugin;

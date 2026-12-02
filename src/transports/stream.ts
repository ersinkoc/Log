/**
 * @oxog/log - Stream Transport
 *
 * Output logs to Node.js writable streams.
 * Node.js only.
 *
 * @packageDocumentation
 */

import type { Transport, LogEntry, StreamTransportOptions } from '../types.js';
import { formatJson } from '../utils/format.js';
import { isNode } from '../utils/env.js';
import { TransportError, EnvironmentError } from '../errors.js';

/**
 * Create a stream transport.
 *
 * @example
 * ```typescript
 * import { streamTransport } from '@oxog/log/transports';
 * import { createWriteStream } from 'fs';
 *
 * const transport = streamTransport({
 *   stream: createWriteStream('./app.log'),
 * });
 * ```
 */
export function streamTransport(options: StreamTransportOptions): Transport {
  if (!isNode()) {
    throw new EnvironmentError('Stream transport is only available in Node.js', 'node');
  }

  const { stream } = options;

  if (!stream) {
    throw new TransportError('Stream is required', 'stream');
  }

  let closed = false;

  // An 'error' event without a listener is thrown as an uncaught exception and
  // takes the process down. Failures are reported through the rejected write
  // (and so the logger's 'error' event) instead; the error is kept so later
  // writes and close() can name it.
  let streamError: Error | undefined;
  const state = stream as { destroyed?: boolean; writableFinished?: boolean };
  if (typeof stream.on === 'function') {
    stream.on('error', (err: Error) => {
      streamError ??= err;
    });
  }

  return {
    name: 'stream',

    write(entry: LogEntry): Promise<void> {
      if (closed) {
        return Promise.reject(new TransportError('Stream is closed', 'stream'));
      }

      if (streamError && state.destroyed) {
        return Promise.reject(
          new TransportError(
            `Failed to write to stream: ${streamError.message}`,
            'stream',
            streamError
          )
        );
      }

      const line = formatJson(entry) + '\n';

      return new Promise((resolve, reject) => {
        const canWrite = stream.write(line, (err) => {
          if (err) {
            reject(new TransportError(`Failed to write to stream: ${err.message}`, 'stream', err));
          } else {
            resolve();
          }
        });

        // Handle backpressure
        if (!canWrite) {
          stream.once('drain', () => {
            resolve();
          });
        }
      });
    },

    flush(): Promise<void> {
      // Most streams don't have explicit flush
      return Promise.resolve();
    },

    async close(): Promise<void> {
      if (closed) return;
      closed = true;

      // A destroyed (e.g. failed) or already finished stream never emits
      // 'finish' again; waiting for it would hang close() forever.
      if (state.destroyed || state.writableFinished) {
        if (streamError) {
          throw new TransportError(
            `Failed to close stream: ${streamError.message}`,
            'stream',
            streamError
          );
        }
        return;
      }

      return new Promise((resolve, reject) => {
        stream.once('finish', resolve);
        stream.once('error', (err: Error) => {
          reject(new TransportError(`Failed to close stream: ${err.message}`, 'stream', err));
        });
        stream.end();
      });
    },

    supports(env: 'node' | 'browser'): boolean {
      return env === 'node';
    },
  };
}

export default streamTransport;

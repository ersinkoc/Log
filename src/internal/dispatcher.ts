/**
 * @oxog/log - Ordered transport dispatch
 *
 * Writes entries to every transport in call order and tracks the writes still
 * in flight, so `flush()` can wait for them.
 *
 * Synchronous (error/fatal) entries go straight to `writeSync()` (or `write()`
 * when a transport has none), so they are written before the log call returns.
 * Keeping them after earlier asynchronous lines is the transport's job:
 * `writeSync()` should first write whatever `write()` accepted but has not
 * written yet, as `fileTransport` does. For transports that cannot, the order
 * of mixed sync/async lines is best effort.
 *
 * @internal
 */

import type { LogEntry, Transport } from '../types.js';

/** Reports a failed write. */
export type WriteErrorHandler = (transport: string, error: unknown, entry: LogEntry) => void;

interface TransportQueue {
  /** Writes started and not yet settled. Never reject. */
  inflight: Set<Promise<void>>;
}

export interface Dispatcher {
  /** Write one entry to every transport. */
  write(entry: LogEntry, sync: boolean, onError: WriteErrorHandler): void;
  /** Resolve once every write started so far has settled. */
  drain(): Promise<void>;
}

const noop = (): void => {};

export function createDispatcher(getTransports: () => readonly Transport[]): Dispatcher {
  const queues = new Map<Transport, TransportQueue>();

  function queueFor(transport: Transport): TransportQueue {
    let queue = queues.get(transport);
    if (!queue) {
      queue = { inflight: new Set() };
      queues.set(transport, queue);
    }
    return queue;
  }

  function start(
    transport: Transport,
    entry: LogEntry,
    sync: boolean,
    onError: WriteErrorHandler
  ): Promise<void> | undefined {
    try {
      const result =
        sync && transport.writeSync ? transport.writeSync(entry) : transport.write(entry);
      if (result && typeof (result as PromiseLike<void>).then === 'function') {
        return Promise.resolve(result).then(noop, (err: unknown) => {
          onError(transport.name, err, entry);
        });
      }
    } catch (err) {
      onError(transport.name, err, entry);
    }
    return undefined;
  }

  function track(queue: TransportQueue, promise: Promise<void>): void {
    const done = (): void => {
      queue.inflight.delete(tracked);
    };
    const tracked: Promise<void> = promise.then(done, done);
    queue.inflight.add(tracked);
  }

  return {
    write(entry, sync, onError) {
      for (const transport of getTransports()) {
        const pending = start(transport, entry, sync, onError);
        if (pending) track(queueFor(transport), pending);
      }
    },

    async drain() {
      const pending: Promise<void>[] = [];
      for (const queue of queues.values()) pending.push(...queue.inflight);
      await Promise.all(pending);
    },
  };
}

/**
 * @oxog/log - Ordered transport dispatch
 *
 * Writes entries to transports so that each transport receives them in call
 * order, even when synchronous (error/fatal) and asynchronous writes are mixed.
 *
 * A synchronous write goes straight to `writeSync()` when the transport has no
 * asynchronous write still in flight. Otherwise it is queued behind the
 * in-flight writes (and every later write is queued behind it), so a line is
 * never written ahead of one logged before it.
 *
 * @internal
 */

import type { LogEntry, Transport } from '../types.js';

/** Reports a failed write. */
export type WriteErrorHandler = (transport: string, error: unknown, entry: LogEntry) => void;

interface TransportQueue {
  /** Writes started (or queued) and not yet settled. Never reject. */
  inflight: Set<Promise<void>>;
  /** Writes waiting for earlier ones before they start. */
  queued: number;
}

export interface Dispatcher {
  /** Write one entry to every transport. */
  write(entry: LogEntry, sync: boolean, onError: WriteErrorHandler): void;
  /** Resolve once every write started or queued so far has settled. */
  drain(): Promise<void>;
}

const noop = (): void => {};

export function createDispatcher(getTransports: () => readonly Transport[]): Dispatcher {
  const queues = new Map<Transport, TransportQueue>();

  function queueFor(transport: Transport): TransportQueue {
    let queue = queues.get(transport);
    if (!queue) {
      queue = { inflight: new Set(), queued: 0 };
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
      const result = sync && transport.writeSync ? transport.writeSync(entry) : transport.write(entry);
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
        const queue = queueFor(transport);

        if (queue.queued > 0 || (sync && queue.inflight.size > 0)) {
          queue.queued++;
          const earlier = Promise.all(queue.inflight);
          track(
            queue,
            earlier.then(() => {
              queue.queued--;
              return start(transport, entry, sync, onError);
            })
          );
          continue;
        }

        const pending = start(transport, entry, sync, onError);
        if (pending) track(queue, pending);
      }
    },

    async drain() {
      // Queued writes are tracked as soon as they are queued, so one snapshot
      // covers everything logged before this call.
      const pending: Promise<void>[] = [];
      for (const queue of queues.values()) pending.push(...queue.inflight);
      await Promise.all(pending);
    },
  };
}

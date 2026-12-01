/**
 * @oxog/log - Internal plugin registry
 *
 * Optional plugins keep their per-logger settings here, keyed by the logger's
 * kernel context, so the logger can read them without widening the public
 * `LogContext` type. Not exported from any entry point.
 *
 * @internal
 */

import type { LogContext, LogEntry } from '../types.js';

/** Settings registered by `sourcePlugin()`. */
export interface SourceSettings {
  depth: number;
  includeColumn: boolean;
  includeFullPath: boolean;
}

/** Settings registered by `correlationPlugin()`. */
export interface CorrelationSettings {
  prefix?: string;
  generator?: () => string;
}

/** Hooks a logger registers so the buffer helpers keep its write order. */
export interface BufferHooks {
  /** Write every buffered entry in order; resolves once they are written. */
  flush(): Promise<LogEntry[]>;
  /** Write every buffered entry synchronously where transports allow it. */
  flushSync(): LogEntry[];
}

export const sourceSettings = new WeakMap<LogContext, SourceSettings>();
export const correlationSettings = new WeakMap<LogContext, CorrelationSettings>();
export const redactPlaceholders = new WeakMap<LogContext, string>();
export const bufferHooks = new WeakMap<LogContext, BufferHooks>();

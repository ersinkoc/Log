/**
 * @oxog/log - Formatting Utilities
 *
 * JSON and pretty formatting for log entries.
 *
 * @packageDocumentation
 */

import type { LogEntry } from '../types.js';
import { LEVEL_LABELS, LEVEL_COLORS } from '../constants.js';
import type { Pigment } from '@oxog/pigment';

/**
 * Marker written in place of a circular value.
 */
const CIRCULAR = '[Circular]';

/**
 * One open object on the path currently being serialized.
 *
 * `JSON.stringify` has no "exit" callback, so a replacer cannot pop its own
 * stack when it leaves an object. Each frame records the object whose properties
 * are being visited (`holder`, i.e. the replacer's `this`) and the value returned
 * for that key (`value`); a frame stays open exactly while we are still inside
 * `value`, so the stack is unwound by dropping trailing frames whose `value` is
 * no longer the current holder.
 */
interface StringifyFrame {
  holder: unknown;
  value: unknown;
  /**
   * The value before the replacer converted it. A Map, Set or Error is
   * replaced by a fresh object on every visit, so a cycle through one of them
   * is only recognisable by the original.
   */
  source: unknown;
}

function unwindStack(stack: StringifyFrame[], holder: unknown): void {
  while (stack.length > 0 && stack[stack.length - 1]!.value !== holder) {
    stack.pop();
  }
}

/**
 * Format a log entry as JSON string.
 * Uses safe stringify to handle circular references.
 *
 * @example
 * ```typescript
 * const json = formatJson(entry);
 * // {"level":30,"time":1234567890,"msg":"Hello"}
 * ```
 */
export function formatJson(entry: LogEntry): string {
  // Use safeStringify to handle circular references
  return safeStringify(entry);
}

/**
 * JSON replacer function to handle special values.
 */
function jsonReplacer(_key: string, value: unknown): unknown {
  // Handle BigInt
  if (typeof value === 'bigint') {
    return value.toString();
  }

  // Handle Error objects
  if (value instanceof Error) {
    const errorObj = value as Error & Record<string, unknown>;
    const result: Record<string, unknown> = {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
    // Copy any additional enumerable properties
    for (const key of Object.keys(errorObj)) {
      if (!(key in result)) {
        result[key] = errorObj[key];
      }
    }
    return result;
  }

  // Handle circular references and special objects
  if (typeof value === 'object' && value !== null) {
    // Handle RegExp
    if (value instanceof RegExp) {
      return value.toString();
    }

    // Handle Date (already handled by JSON.stringify, but explicit for clarity)
    if (value instanceof Date) {
      return value.toISOString();
    }

    // Handle Map
    if (value instanceof Map) {
      return Object.fromEntries(value);
    }

    // Handle Set
    if (value instanceof Set) {
      return Array.from(value);
    }
  }

  return value;
}

/**
 * Safe JSON stringify with circular reference handling.
 *
 * @example
 * ```typescript
 * const obj = { a: 1 };
 * obj.self = obj; // circular
 * safeStringify(obj); // {"a":1,"self":"[Circular]"}
 * ```
 */
export function safeStringify(value: unknown, indent?: number): string {
  // Objects we are currently inside, so only true cycles are replaced.
  const stack: StringifyFrame[] = [];

  return JSON.stringify(
    value,
    function (this: unknown, _key, val) {
      unwindStack(stack, this);

      // First apply the standard replacer
      const replaced = jsonReplacer(_key, val);

      // Then check for circular references: a value is circular only when it is
      // an object we are already inside. A value referenced twice is not.
      if (typeof replaced === 'object' && replaced !== null) {
        for (const frame of stack) {
          if (frame.value === replaced || frame.source === val) {
            return CIRCULAR;
          }
        }
        // JSON.stringify descends into the object we return here, so this is the
        // object later calls will report as their holder.
        stack.push({ holder: this, value: replaced, source: val });
      }

      return replaced;
    },
    indent
  );
}

/**
 * Format a log entry as pretty string with colors.
 *
 * @example
 * ```typescript
 * const pretty = formatPretty(entry, pigment);
 * // [14:30:22] INFO  Hello world
 * ```
 */
export function formatPretty(
  entry: LogEntry,
  pigment?: Pigment,
  options: { timestamp?: boolean; source?: boolean } = {}
): string {
  const parts: string[] = [];
  const { timestamp = true, source = true } = options;

  // Timestamp
  if (timestamp && entry.time) {
    const time = formatTime(entry.time);
    parts.push(pigment ? pigment.gray(`[${time}]`) : `[${time}]`);
  }

  // Level
  const levelLabel = LEVEL_LABELS[entry.levelName] || entry.levelName.toUpperCase();
  const levelColor = LEVEL_COLORS[entry.levelName] || 'white';

  if (pigment) {
    const colorFn = (pigment as unknown as Record<string, (s: string) => string>)[levelColor];
    parts.push(colorFn ? colorFn(levelLabel) : levelLabel);
  } else {
    parts.push(levelLabel);
  }

  // Source location
  if (source && entry.file) {
    const location = entry.line ? `${entry.file}:${entry.line}` : entry.file;
    parts.push(pigment ? pigment.dim(`(${location})`) : `(${location})`);
  }

  // Message
  if (entry.msg) {
    parts.push(entry.msg);
  }

  // Extra data (excluding standard fields)
  const extra = getExtraFields(entry);
  if (Object.keys(extra).length > 0) {
    const extraStr = safeStringify(extra);
    parts.push(pigment ? pigment.dim(extraStr) : extraStr);
  }

  // Error: stack, code and cause chain
  const errorBlock = formatErrorBlock(entry.err);
  if (errorBlock) {
    parts.push('\n' + (pigment ? pigment.red(errorBlock) : errorBlock));
  }

  return parts.join(' ');
}

/** Causes shown below an error before the chain is cut off. */
const MAX_CAUSES = 10;

/** Text for a value of unknown type: objects as JSON, everything else via String(). */
function plainText(value: unknown): string {
  return typeof value === 'object' && value !== null ? safeStringify(value) : String(value);
}

/** `Name: message [code]` for one error-like value (an entry's `err` or a cause). */
function describeError(value: Record<string, unknown>, withCode = true): string {
  const name = typeof value['name'] === 'string' ? value['name'] : 'Error';
  const message = typeof value['message'] === 'string' ? value['message'] : '';
  const code = withCode && value['code'] !== undefined ? ` [${plainText(value['code'])}]` : '';
  return `${name}: ${message}${code}`;
}

/**
 * The error part of a pretty line: the stack (or `Name: message` without one),
 * `code: ...` when the error has a code, then one compact `Caused by: ...` line
 * per cause. A cause seen before in the chain is shown as `[Circular]`.
 * Returns undefined when there is nothing to show beyond the message.
 *
 * @internal
 */
export function formatErrorBlock(err: LogEntry['err']): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const hasCode = err.code !== undefined;
  const hasCause = err.cause !== undefined;
  if (!err.stack && !hasCode && !hasCause) return undefined;

  // The code gets a line of its own below, so the header leaves it out.
  const lines = [err.stack || describeError(err, false)];
  if (hasCode) lines.push(`code: ${plainText(err.code)}`);

  const seen = new Set<unknown>([err]);
  let cause: unknown = err.cause;
  for (let depth = 0; cause !== undefined; depth++) {
    if (depth === MAX_CAUSES) {
      lines.push('Caused by: ...');
      break;
    }
    if (cause === '[Circular]' || seen.has(cause)) {
      lines.push('Caused by: [Circular]');
      break;
    }
    if (cause === null || typeof cause !== 'object') {
      lines.push(`Caused by: ${plainText(cause)}`);
      break;
    }
    seen.add(cause);
    const record = cause as Record<string, unknown>;
    lines.push(`Caused by: ${'message' in record ? describeError(record) : safeStringify(record)}`);
    cause = record['cause'];
  }

  return lines.join('\n');
}

/**
 * Get extra fields from entry (excluding standard fields).
 */
function getExtraFields(entry: LogEntry): Record<string, unknown> {
  // Fields rendered elsewhere on the line. Everything else (including
  // correlationId, duration and name) is shown as extra data.
  const standardFields = new Set([
    'level',
    'levelName',
    'time',
    'msg',
    'file',
    'line',
    'column',
    'err',
  ]);

  const extra: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry)) {
    if (!standardFields.has(key)) {
      extra[key] = value;
    }
  }
  return extra;
}

/**
 * Format timestamp as HH:MM:SS.
 */
export function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const seconds = date.getSeconds().toString().padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

/**
 * Format timestamp as ISO 8601 string.
 */
export function formatIso(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

/**
 * Format duration in human-readable format.
 *
 * @example
 * ```typescript
 * formatDuration(45);      // '45ms'
 * formatDuration(1500);    // '1.50s'
 * formatDuration(90000);   // '1m 30s'
 * ```
 */
export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${ms}ms`;
  }

  if (ms < 60000) {
    return `${(ms / 1000).toFixed(2)}s`;
  }

  const minutes = Math.floor(ms / 60000);
  const seconds = Math.round((ms % 60000) / 1000);
  return `${minutes}m ${seconds}s`;
}

/**
 * Format bytes in human-readable format.
 *
 * @example
 * ```typescript
 * formatBytes(1024);      // '1 KB'
 * formatBytes(1048576);   // '1 MB'
 * ```
 */
export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let unitIndex = 0;
  let value = bytes;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex++;
  }

  return `${value.toFixed(unitIndex > 0 ? 2 : 0)} ${units[unitIndex]}`;
}

/**
 * Truncate a string to a maximum length.
 *
 * @example
 * ```typescript
 * truncate('Hello world', 8); // 'Hello...'
 * ```
 */
export function truncate(str: string, maxLength: number, suffix = '...'): string {
  if (str.length <= maxLength) return str;
  if (maxLength <= 0) return '';
  const keep = maxLength - suffix.length;
  // The suffix alone would already exceed the budget, so cut hard instead of
  // passing a negative end index to slice (which counts from the end).
  if (keep <= 0) return str.slice(0, maxLength);
  return str.slice(0, keep) + suffix;
}

/**
 * Indent a multi-line string.
 */
export function indent(str: string, spaces = 2): string {
  const pad = ' '.repeat(spaces);
  return str
    .split('\n')
    .map((line) => pad + line)
    .join('\n');
}

/**
 * @oxog/log - Console Transport
 *
 * Output logs to console with optional colors.
 *
 * @packageDocumentation
 */

import type { Transport, LogEntry, ConsoleTransportOptions, LogLevelName } from '../types.js';
import { formatErrorBlock, formatJson, safeStringify } from '../utils/format.js';
import { LogLevel } from '../types.js';
import { isBrowser, shouldUseColors } from '../utils/env.js';

/**
 * Default level colors for console output.
 */
const DEFAULT_LEVEL_COLORS: Record<LogLevelName, string> = {
  trace: 'gray',
  debug: 'cyan',
  info: 'blue',
  warn: 'yellow',
  error: 'red',
  fatal: 'magenta',
};

/**
 * Create a console transport.
 *
 * @example
 * ```typescript
 * import { consoleTransport } from '@oxog/log/transports';
 *
 * const transport = consoleTransport({ colors: true });
 * ```
 */
export function consoleTransport(options: ConsoleTransportOptions = {}): Transport {
  const {
    colors = shouldUseColors(),
    timestamp = true,
    levelColors = {},
    format = 'auto',
  } = options;

  // Merge level colors
  const mergedColors = { ...DEFAULT_LEVEL_COLORS, ...levelColors };

  // 'auto' keeps the historical behaviour: a human-readable line when colors
  // are on, one JSON object per line otherwise.
  const pretty = format === 'pretty' || (format !== 'json' && colors);

  // Format entry for Node.js output
  function formatEntry(entry: LogEntry): string {
    if (pretty) {
      return formatLine(entry, mergedColors, timestamp, colors);
    }
    if (!timestamp) {
      const { time: _time, ...rest } = entry;
      return formatJson(rest as LogEntry);
    }
    return formatJson(entry);
  }

  return {
    name: 'console',

    write(entry: LogEntry): void {
      if (isBrowser()) {
        // In browser, use console methods directly
        writeToBrowserConsole(entry, colors);
        return;
      }

      // In Node.js, format and write to stdout/stderr
      const output = formatEntry(entry);

      // Write to appropriate stream
      if (entry.level >= LogLevel.Error) {
        // Error and Fatal to stderr
        process.stderr.write(output + '\n');
      } else {
        process.stdout.write(output + '\n');
      }
    },

    writeSync(entry: LogEntry): void {
      if (isBrowser()) {
        // Browser console is inherently synchronous
        writeToBrowserConsole(entry, colors);
        return;
      }

      // In Node.js, use synchronous file descriptor writes for true blocking
      const output = formatEntry(entry) + '\n';

      try {
        // Dynamic import of fs would be async, so we use process.stdout/stderr
        // which are synchronous when writing to a TTY or when piped
        if (entry.level >= LogLevel.Error) {
          process.stderr.write(output);
        } else {
          process.stdout.write(output);
        }

        // Note: process.stdout.write is actually synchronous when:
        // 1. Writing to a TTY (terminal)
        // 2. The internal buffer is not full
        // For truly blocking writes to files, use fs.writeFileSync
      } catch {
        // If write fails, there's not much we can do in sync mode
        // The error will be visible if stderr is available
      }
    },

    flush(): void {
      // Console doesn't need flushing
    },

    close(): void {
      // Console doesn't need closing
    },

    supports(): boolean {
      return true; // Works in both environments
    },
  };
}

/**
 * Format entry as a human-readable line, with ANSI colors when enabled.
 */
function formatLine(
  entry: LogEntry,
  levelColors: Record<LogLevelName, string>,
  showTimestamp: boolean,
  colors: boolean
): string {
  const paint = (code: string, text: string): string => (colors ? `${code}${text}\x1b[0m` : text);
  const parts: string[] = [];

  // Timestamp
  if (showTimestamp && entry.time) {
    const time = formatTime(entry.time);
    parts.push(paint('\x1b[90m', `[${time}]`));
  }

  // Level with color
  const color = getAnsiColor(levelColors[entry.levelName] || 'white');
  const levelLabel = entry.levelName.toUpperCase().padEnd(5);
  parts.push(paint(color, levelLabel));

  // Source location
  if (entry.file) {
    let location = String(entry.file);
    if (entry.line) location += `:${entry.line}`;
    if (entry.line && entry.column) location += `:${entry.column}`;
    parts.push(paint('\x1b[90m', `(${location})`));
  }

  // Message
  if (entry.msg) {
    parts.push(entry.msg);
  }

  // Extra data
  const extra = getExtraFields(entry);
  if (Object.keys(extra).length > 0) {
    parts.push(paint('\x1b[90m', safeStringify(extra)));
  }

  // Error: stack, code and cause chain
  const errorBlock = formatErrorBlock(entry.err);
  if (errorBlock) {
    parts.push('\n' + paint('\x1b[31m', errorBlock));
  }

  return parts.join(' ');
}

/**
 * Get ANSI color code for a color name.
 */
function getAnsiColor(colorName: string): string {
  const colors: Record<string, string> = {
    black: '\x1b[30m',
    red: '\x1b[31m',
    green: '\x1b[32m',
    yellow: '\x1b[33m',
    blue: '\x1b[34m',
    magenta: '\x1b[35m',
    cyan: '\x1b[36m',
    white: '\x1b[37m',
    gray: '\x1b[90m',
    grey: '\x1b[90m',
  };
  return colors[colorName] || '\x1b[0m';
}

/**
 * Format timestamp as HH:MM:SS.
 */
function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toTimeString().slice(0, 8);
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
 * Write to browser console with styling.
 */
function writeToBrowserConsole(entry: LogEntry, styled: boolean): void {
  const method = getConsoleMethod(entry.levelName);
  const consoleObj = console as unknown as Record<string, (...args: unknown[]) => void>;

  if (styled) {
    const styles = getBrowserStyles(entry.levelName);
    const label = `%c[${entry.levelName.toUpperCase()}]`;

    const extra = getExtraFields(entry);
    if (Object.keys(extra).length > 0) {
      consoleObj[method]!(label, styles, entry.msg, extra);
    } else {
      consoleObj[method]!(label, styles, entry.msg);
    }
  } else {
    consoleObj[method]!(`[${entry.levelName.toUpperCase()}]`, entry.msg, entry);
  }
}

/**
 * Get console method for level.
 */
function getConsoleMethod(levelName: LogLevelName): string {
  switch (levelName) {
    case 'trace':
    case 'debug':
      return 'debug';
    case 'info':
      return 'info';
    case 'warn':
      return 'warn';
    case 'error':
    case 'fatal':
      return 'error';
    default:
      return 'log';
  }
}

/**
 * Get browser CSS styles for level.
 */
function getBrowserStyles(levelName: LogLevelName): string {
  const colors: Record<LogLevelName, string> = {
    trace: '#888888',
    debug: '#00bcd4',
    info: '#2196f3',
    warn: '#ff9800',
    error: '#f44336',
    fatal: '#9c27b0',
  };
  return `color: ${colors[levelName]}; font-weight: bold;`;
}

export default consoleTransport;

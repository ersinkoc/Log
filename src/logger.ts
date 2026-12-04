/**
 * @oxog/log - Logger Factory
 *
 * Creates logger instances with plugin-based architecture.
 *
 * @packageDocumentation
 */

import { createKernel } from '@oxog/plugin';
import { createEmitter } from '@oxog/emitter';
import { pigment } from '@oxog/pigment';
import type { Plugin } from '@oxog/types';
import type {
  Logger,
  LoggerOptions,
  LogEntry,
  LogContext,
  LogEvents,
  LogLevelName,
  LogLevel,
  Transport,
  Format,
  Unsubscribe,
} from './types.js';
import {
  LOG_LEVELS,
  LEVEL_NAMES,
  DEFAULT_NAME,
  DEFAULT_LEVEL,
  DEFAULT_FORMAT,
  DEFAULT_BUFFER_OPTIONS,
  REDACTED_VALUE,
} from './constants.js';
import { isNode, shouldUseColors } from './utils/env.js';
import { captureCallerLocation } from './utils/source.js';
import { consoleTransport } from './transports/console.js';
import { levelPlugin } from './plugins/core/level.js';
import { formatPlugin } from './plugins/core/format.js';
import { timestampPlugin } from './plugins/core/timestamp.js';
import { bufferPlugin } from './plugins/optional/buffer.js';
import { generateCorrelationIdWith } from './plugins/optional/correlation.js';
import { ConfigError } from './errors.js';
import { createDispatcher, type WriteErrorHandler } from './internal/dispatcher.js';
import {
  compileRedaction,
  redactEntryFields,
  type CompiledRedaction,
} from './internal/redact-entry.js';
import {
  bufferHooks,
  correlationSettings,
  redactPlaceholders,
  sourceSettings,
  type SourceSettings,
} from './internal/registry.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFunction = (...args: any[]) => unknown;

/**
 * Create a logger instance.
 *
 * @example
 * ```typescript
 * import { createLogger } from '@oxog/log';
 *
 * const logger = createLogger({
 *   name: 'my-app',
 *   level: 'debug',
 *   transports: [consoleTransport()],
 * });
 *
 * logger.info('Hello, world!');
 * ```
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  return createLoggerInternal(options);
}

/**
 * Write path shared by a logger and every child created from it, so buffering
 * and write ordering span the whole family.
 */
interface Sink {
  write(entry: LogEntry, sync: boolean, onError: WriteErrorHandler): void;
  /** Write buffered entries and wait for every write in flight. */
  flush(): Promise<void>;
}

/** Buffered loggers whose pending entries must be written at process exit. */
const flushAtExit = new Set<() => void>();
let exitHookInstalled = false;

function registerExitFlush(flush: () => void): void {
  if (!isNode() || typeof process.on !== 'function') return;
  flushAtExit.add(flush);
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    process.on('exit', () => {
      for (const pending of [...flushAtExit]) {
        try {
          pending();
        } catch {
          // Nothing more can be done while the process exits.
        }
      }
    });
  }
}

const DEFAULT_SOURCE_SETTINGS: SourceSettings = {
  depth: 0,
  includeColumn: false,
  includeFullPath: false,
};

function createLoggerInternal(options: LoggerOptions, parentSink?: Sink): Logger {
  const {
    name = DEFAULT_NAME,
    level = DEFAULT_LEVEL,
    format = DEFAULT_FORMAT,
    colors,
    transports = [],
    redact = [],
    source = false,
    timestamp = true,
    sync = { fatal: true, error: true },
    buffer,
    context: initialContext = {},
    plugins = [],
  } = options;

  // Validate level. `in` would also match Object.prototype keys such as
  // "constructor" or "toString", so check for an own property instead.
  if (!Object.prototype.hasOwnProperty.call(LOG_LEVELS, level)) {
    throw new ConfigError(`Invalid log level: ${level}`, 'level');
  }

  // `name` is only written into entries when it was given explicitly.
  const includeName = options.name !== undefined;

  // Colors: explicit option, else TTY / NO_COLOR / FORCE_COLOR detection.
  const useColors = colors ?? shouldUseColors();
  const resolvedFormat = resolveFormat(format, useColors);

  // Create event emitter. A listener that throws is reported here: the
  // 'error' event carries transport failures ({ transport, error, entry }),
  // not listener errors.
  const emitter = createEmitter<LogEvents>({
    onError: (error, eventName) => {
      console.error(`[@oxog/log] '${eventName}' listener threw:`, error);
    },
  });

  // Setup transports
  const activeTransports: Transport[] = [];
  const env = isNode() ? 'node' : 'browser';

  // Add default console transport if none specified
  if (transports.length === 0) {
    activeTransports.push(
      consoleTransport({ colors: useColors, format: resolvedFormat, timestamp })
    );
  } else {
    for (const transport of transports) {
      if (!transport.supports || transport.supports(env)) {
        activeTransports.push(transport);
      }
    }
  }

  // Create kernel context
  const kernelContext: LogContext = {
    name,
    level: LOG_LEVELS[level],
    format: resolvedFormat,
    colors: useColors,
    timestamp,
    source,
    transports: activeTransports,
    redactPaths: [...redact],
    bindings: { ...initialContext },
    correlationId: undefined,
    pigment,
    emitter,
    syncLevels: {
      trace: sync.trace ?? false,
      debug: sync.debug ?? false,
      info: sync.info ?? false,
      warn: sync.warn ?? false,
      error: sync.error ?? true,
      fatal: sync.fatal ?? true,
    },
    bufferOptions: buffer ?? {},
    timers: new Map(),
    buffer: [],
    flushTimerId: undefined,
  };

  // Create kernel with plugins
  const kernel = createKernel<LogContext>({
    context: kernelContext,
    // A failing plugin hook (onDestroy on close()) goes to the plugin's own
    // onError; one without onError is reported here instead of vanishing.
    onError: (error, pluginName) => {
      if (!kernel.getPlugin(pluginName)?.onError) {
        console.error(`[@oxog/log] Plugin "${pluginName}" failed:`, error);
      }
    },
  });

  // Emit on the logger's emitter and on the kernel, so plugins can subscribe
  // with kernel.on() as well as logger.on().
  function emit<K extends keyof LogEvents>(event: K, payload: LogEvents[K]): void {
    emitter.emit(event, payload);
    if (!kernel.isDestroyed()) {
      kernel.emit(event as string, payload);
    }
  }

  // Track if logger is closed
  let closed = false;

  // Emit transport error
  function emitTransportError(transportName: string, error: unknown, entry?: LogEntry): void {
    const err = error instanceof Error ? error : new Error(String(error));
    const listened = emitter.listenerCount('error') > 0;
    emit('error', { transport: transportName, error: err, entry });

    // Fallback to stderr for critical visibility
    if (isNode()) {
      process.stderr.write(`[LOG TRANSPORT ERROR] ${transportName}: ${err.message}\n`);
    } else if (!listened) {
      console.error(`[@oxog/log] Transport ${transportName} failed:`, err);
    }
  }

  // The root logger owns the write path; children reuse their parent's.
  const sink: Sink = parentSink ?? createRootSink();

  function createRootSink(): Sink {
    const dispatcher = createDispatcher(() => activeTransports);
    // Which logger's error handler reports a buffered entry's write failure.
    const errorHandlers = new WeakMap<LogEntry, WriteErrorHandler>();

    function buffering(): boolean {
      return !closed && kernel.hasPlugin('buffer');
    }

    function writeBuffered(sync: boolean): LogEntry[] {
      const ctx = kernel.getContext();
      const entries = ctx.buffer ?? [];
      if (entries.length === 0) return [];
      ctx.buffer = [];
      flushAtExit.delete(exitFlush);
      for (const entry of entries) {
        dispatcher.write(entry, sync, errorHandlers.get(entry) ?? emitTransportError);
      }
      return entries;
    }

    function exitFlush(): void {
      writeBuffered(true);
    }

    bufferHooks.set(kernelContext, {
      async flush() {
        const entries = writeBuffered(false);
        await dispatcher.drain();
        return entries;
      },
      flushSync: () => writeBuffered(true),
    });

    return {
      write(entry, isSync, onError) {
        const ctx = kernel.getContext();
        if (isSync || !buffering()) {
          // Anything still buffered was logged earlier: write it first.
          writeBuffered(isSync);
          dispatcher.write(entry, isSync, onError);
          return;
        }

        ctx.buffer.push(entry);
        errorHandlers.set(entry, onError);
        registerExitFlush(exitFlush);
        if (ctx.buffer.length >= (ctx.bufferOptions.size ?? DEFAULT_BUFFER_OPTIONS.size)) {
          writeBuffered(false);
        }
      },

      async flush() {
        writeBuffered(false);
        await dispatcher.drain();
      },
    };
  }

  // Install core plugins
  kernel.use(levelPlugin());
  kernel.use(formatPlugin());
  kernel.use(timestampPlugin());

  // The `buffer` option installs the buffer plugin (unless one is passed in).
  if (buffer && !plugins.some((plugin) => plugin.name === 'buffer')) {
    kernel.use(bufferPlugin(buffer));
  }

  // Install user plugins
  for (const plugin of plugins) {
    kernel.use(plugin);
  }

  // Redaction paths compiled once per change of ctx.redactPaths.
  let compiledFor: string[] | undefined;
  let compiled: CompiledRedaction | undefined;

  function redactEntry(ctx: LogContext, entry: LogEntry): LogEntry {
    const paths = ctx.redactPaths;
    if (!paths || paths.length === 0) return entry;
    if (paths !== compiledFor || !compiled) {
      compiled = compileRedaction(paths);
      compiledFor = paths;
    }
    return redactEntryFields(entry, compiled, redactPlaceholders.get(ctx) ?? REDACTED_VALUE);
  }

  // Create log entry
  function createEntry(
    levelNum: LogLevel,
    levelName: LogLevelName,
    msg: string,
    data: Record<string, unknown> | undefined,
    error: Error | undefined,
    caller: AnyFunction
  ): LogEntry {
    const ctx = kernel.getContext();

    // Bindings and caller data are spread first so that a payload key named
    // "level", "levelName", "time" or "msg" cannot overwrite the entry's own
    // metadata.
    const entry: LogEntry = {
      ...(includeName ? { name: ctx.name } : {}),
      ...ctx.bindings,
      ...data,
      level: levelNum,
      levelName,
      time: Date.now(),
      msg,
    };

    // Add error if present
    if (error) {
      entry.err = serializeError(error, new Set());
    }

    // Add correlation ID if set
    if (ctx.correlationId) {
      entry.correlationId = ctx.correlationId;
    }

    // Add the caller's location (source option or sourcePlugin)
    if (ctx.source) {
      const settings = sourceSettings.get(ctx) ?? DEFAULT_SOURCE_SETTINGS;
      const location = captureCallerLocation(caller, settings.depth);
      if (location) {
        entry.file = settings.includeFullPath ? (location.path ?? location.file) : location.file;
        entry.line = location.line;
        if (settings.includeColumn && location.column) {
          entry.column = location.column;
        }
      }
    }

    return redactEntry(ctx, entry);
  }

  // Check if level is enabled
  function isEnabled(levelNum: LogLevel): boolean {
    const ctx = kernel.getContext();
    return levelNum >= ctx.level;
  }

  // Should write sync
  function shouldSync(levelName: LogLevelName): boolean {
    const ctx = kernel.getContext();
    return ctx.syncLevels[levelName] ?? false;
  }

  // Generic log method. `caller` is the public function the user called; the
  // source location is taken from the frame that called it.
  function log(
    levelNum: LogLevel,
    levelName: LogLevelName,
    msgOrObj: string | object,
    msgOrUndefined: string | undefined,
    caller: AnyFunction
  ): void {
    if (!isEnabled(levelNum)) return;

    let msg: string;
    let data: Record<string, unknown> | undefined;
    let error: Error | undefined;

    if (typeof msgOrObj === 'string') {
      msg = msgOrObj;
    } else if (msgOrObj instanceof Error) {
      msg = msgOrUndefined ?? msgOrObj.message;
      error = msgOrObj;
    } else {
      msg = msgOrUndefined ?? '';
      data = msgOrObj as Record<string, unknown>;
    }

    const entry = createEntry(levelNum, levelName, msg, data, error, caller);

    // Emit events
    emit('log', entry);
    emit(`log:${levelName}` as keyof LogEvents, entry);

    if (closed) return;

    // Sync levels are written before this call returns. Transports keep them
    // after earlier lines by writing pending data first in writeSync().
    sink.write(entry, shouldSync(levelName), emitTransportError);
  }

  // Options for child loggers: they share this logger's write path (and
  // buffer), so they must not install a buffer of their own.
  function childOptions(bindings: Record<string, unknown>): LoggerOptions {
    const ctx = kernel.getContext();
    return {
      ...options,
      // Carry over the level currently in effect, not the one captured in
      // options at construction time, so a runtime setLevel() is inherited.
      level: LEVEL_NAMES[ctx.level] ?? level,
      context: { ...ctx.bindings, ...bindings },
      transports: activeTransports,
      buffer: undefined,
      plugins: plugins.filter((plugin) => plugin.name !== 'buffer'),
    };
  }

  // Create the logger object
  const logger: Logger = {
    // Log methods with overloads
    trace: function trace(msgOrObj: string | object, msg?: string): void {
      log(LOG_LEVELS.trace, 'trace', msgOrObj, msg, trace);
    },

    debug: function debug(msgOrObj: string | object, msg?: string): void {
      log(LOG_LEVELS.debug, 'debug', msgOrObj, msg, debug);
    },

    info: function info(msgOrObj: string | object, msg?: string): void {
      log(LOG_LEVELS.info, 'info', msgOrObj, msg, info);
    },

    warn: function warn(msgOrObj: string | object, msg?: string): void {
      log(LOG_LEVELS.warn, 'warn', msgOrObj, msg, warn);
    },

    error: function error(msgOrObj: string | object | Error, msg?: string): void {
      log(LOG_LEVELS.error, 'error', msgOrObj, msg, error);
    },

    fatal: function fatal(msgOrObj: string | object | Error, msg?: string): void {
      log(LOG_LEVELS.fatal, 'fatal', msgOrObj, msg, fatal);
    },

    // Level management
    getLevel(): LogLevelName {
      const ctx = kernel.getContext();
      return LEVEL_NAMES[ctx.level] ?? 'info';
    },

    setLevel(newLevel: LogLevelName): void {
      if (!Object.prototype.hasOwnProperty.call(LOG_LEVELS, newLevel)) {
        throw new ConfigError(`Invalid log level: ${newLevel}`, 'level');
      }
      const ctx = kernel.getContext();
      ctx.level = LOG_LEVELS[newLevel];
    },

    isLevelEnabled(levelName: LogLevelName): boolean {
      return isEnabled(LOG_LEVELS[levelName]);
    },

    // Child logger
    child(bindings: Record<string, unknown>): Logger {
      return createLoggerInternal(childOptions(bindings), sink);
    },

    // Correlation
    withCorrelation(id?: string): Logger {
      const ctx = kernel.getContext();
      const settings = correlationSettings.get(ctx);
      const correlationId = id ?? (settings ? generateCorrelationIdWith(settings) : generateUuid());
      const childLogger = createLoggerInternal(childOptions({}), sink);
      // Set correlation ID on child's context
      (childLogger as unknown as { _getContext: () => LogContext })._getContext().correlationId =
        correlationId;
      return childLogger;
    },

    // Timing
    time(label: string): void {
      const ctx = kernel.getContext();
      ctx.timers.set(label, performance.now());
    },

    timeEnd: function timeEnd(label: string): void {
      const ctx = kernel.getContext();
      const start = ctx.timers.get(label);
      if (start === undefined) {
        log(LOG_LEVELS.warn, 'warn', `Timer '${label}' does not exist`, undefined, timeEnd);
        return;
      }

      const duration = performance.now() - start;
      ctx.timers.delete(label);

      log(
        LOG_LEVELS.debug,
        'debug',
        { label, duration },
        `${label}: ${duration.toFixed(2)}ms`,
        timeEnd
      );
    },

    timeAsync: async function timeAsync<T>(label: string, fn: () => Promise<T>): Promise<T> {
      const start = performance.now();
      try {
        return await fn();
      } finally {
        const duration = performance.now() - start;
        log(
          LOG_LEVELS.debug,
          'debug',
          { label, duration },
          `${label}: ${duration.toFixed(2)}ms`,
          timeAsync
        );
      }
    },

    startTimer(label: string): () => void {
      const start = performance.now();
      const stop = (): void => {
        const duration = performance.now() - start;
        log(
          LOG_LEVELS.debug,
          'debug',
          { label, duration },
          `${label}: ${duration.toFixed(2)}ms`,
          stop
        );
      };
      return stop;
    },

    // Plugin management
    use(plugin: Plugin<LogContext>): Logger {
      kernel.use(plugin);
      return logger;
    },

    unregister(pluginName: string): boolean {
      const plugin = kernel.getPlugin(pluginName);
      const removed = kernel.unregister(pluginName);
      // The logger never init()s its kernel, so the kernel skips onDestroy()
      // on unregister: run it here, so the plugin releases its timers.
      // A cleanup error does not break unregister(): it is reported instead.
      if (removed && plugin?.onDestroy && !kernel.isInitialized()) {
        const report = (error: unknown): void => reportPluginError(plugin, error);
        try {
          void Promise.resolve(plugin.onDestroy()).catch(report);
        } catch (error) {
          report(error);
        }
      }
      return removed;
    },

    hasPlugin(pluginName: string): boolean {
      return kernel.hasPlugin(pluginName);
    },

    listPlugins(): Plugin<LogContext>[] {
      // A closed logger has no active plugins.
      return closed ? [] : [...kernel.listPlugins()];
    },

    // Event handling
    on<K extends keyof LogEvents>(event: K, handler: (payload: LogEvents[K]) => void): Unsubscribe {
      return emitter.on(event, handler);
    },

    // Lifecycle
    async flush(): Promise<void> {
      // Buffered entries and writes still in flight come first.
      await sink.flush();

      const promises: Promise<void>[] = [];

      for (const transport of activeTransports) {
        if (transport.flush) {
          try {
            const result = transport.flush();
            if (result instanceof Promise) {
              promises.push(result.catch((err) => emitTransportError(transport.name, err)));
            }
          } catch (err) {
            emitTransportError(transport.name, err);
          }
        }
      }

      await Promise.all(promises);
      emit('flush', undefined);
    },

    async close(): Promise<void> {
      if (closed) return;
      closed = true;

      // Stop flush interval timer if running
      const ctx = kernel.getContext();
      if (ctx.flushTimerId) {
        clearInterval(ctx.flushTimerId);
        ctx.flushTimerId = undefined;
      }

      // Write buffered entries, wait for writes in flight, flush transports
      await logger.flush();

      // Close transports
      const promises: Promise<void>[] = [];

      for (const transport of activeTransports) {
        if (transport.close) {
          try {
            const result = transport.close();
            if (result instanceof Promise) {
              promises.push(result.catch((err) => emitTransportError(transport.name, err)));
            }
          } catch (err) {
            emitTransportError(transport.name, err);
          }
        }
      }

      await Promise.all(promises);

      // Kernel subscribers hear 'close' before the kernel is destroyed.
      if (!kernel.isDestroyed()) kernel.emit('close', undefined);

      // Destroy kernel
      await kernel.destroy();

      emitter.emit('close', undefined);
    },

    async destroy(): Promise<void> {
      return logger.close();
    },

    // Internal method for getting context
    _getContext(): LogContext {
      return kernel.getContext();
    },
  } as Logger & { _getContext(): LogContext };

  return logger;
}

/**
 * Report an error from a plugin hook nobody awaits to the plugin's onError, or
 * to console.error when it has none or when onError itself throws.
 */
function reportPluginError(plugin: Plugin<LogContext>, error: unknown): void {
  const err = error instanceof Error ? error : new Error(String(error));
  if (!plugin.onError) {
    console.error(`[@oxog/log] Plugin "${plugin.name}" failed:`, err);
    return;
  }
  try {
    plugin.onError(err);
  } catch (onErrorFailure) {
    console.error(`[@oxog/log] onError of plugin "${plugin.name}" threw:`, onErrorFailure);
  }
}

/** Read a property that may be a throwing getter. */
function readField(source: Record<string, unknown>, key: string): unknown {
  try {
    return source[key];
  } catch (err) {
    return `[Getter threw: ${err instanceof Error ? err.message : String(err)}]`;
  }
}

/**
 * Plain-object form of an Error for `entry.err`: name, message and stack, the
 * error's own enumerable fields (such as `code`), `code` even when it is not
 * enumerable, and `cause`, serialized the same way when it is an Error. An error
 * that appears again in its own cause chain becomes "[Circular]".
 */
function serializeError(error: Error, seen: Set<Error>): NonNullable<LogEntry['err']> {
  seen.add(error);
  const source = error as Error & Record<string, unknown>;
  const result: Record<string, unknown> = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  };

  let keys: string[] = [];
  try {
    keys = Object.keys(source);
  } catch {
    // A proxy or exotic object without enumerable keys: keep the basics.
  }
  for (const key of keys) {
    if (key === 'cause' || Object.prototype.hasOwnProperty.call(result, key)) continue;
    // defineProperty: a "__proto__" key must stay a field, not set the prototype.
    Object.defineProperty(result, key, {
      value: readField(source, key),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  if (!('code' in result) && 'code' in source) {
    const code = readField(source, 'code');
    if (code !== undefined) result.code = code;
  }

  if ('cause' in source) {
    const cause = readField(source, 'cause');
    if (cause !== undefined) {
      result.cause =
        cause instanceof Error
          ? seen.has(cause)
            ? '[Circular]'
            : serializeError(cause, seen)
          : cause;
    }
  }

  return result as NonNullable<LogEntry['err']>;
}

/**
 * Resolve the format option: `'auto'` means a human-readable line when colors
 * are on (a TTY, or FORCE_COLOR / `colors: true`), JSON otherwise.
 */
function resolveFormat(format: Format, colors: boolean): 'json' | 'pretty' {
  if (format === 'json' || format === 'pretty') {
    return format;
  }
  return colors ? 'pretty' : 'json';
}

/**
 * Generate a unique correlation ID (UUID v4 shape).
 */
function generateUuid(): string {
  // Simple UUID v4-like generation
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export default createLogger;

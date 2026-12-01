import { CodeBlock } from '../components/code/CodeBlock';

export function API() {
  return (
    <div className="container mx-auto px-4 py-12">
      <div className="max-w-4xl mx-auto prose prose-zinc dark:prose-invert">
        <h1>API Reference</h1>
        <p className="lead">Complete API documentation for @oxog/log.</p>

        <h2>createLogger(options?)</h2>
        <p>Creates a new logger instance.</p>
        <CodeBlock
          code={`import { createLogger } from '@oxog/log';

const log = createLogger({ level: 'debug' });`}
          language="typescript"
        />

        <h3>Options</h3>
        <table>
          <thead>
            <tr>
              <th>Option</th>
              <th>Type</th>
              <th>Default</th>
              <th>Description</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><code>level</code></td>
              <td><code>LogLevelName</code></td>
              <td><code>'info'</code></td>
              <td>Minimum log level. An unknown name throws <code>ConfigError</code></td>
            </tr>
            <tr>
              <td><code>colors</code></td>
              <td><code>boolean</code></td>
              <td>stdout is a TTY and <code>NO_COLOR</code> unset</td>
              <td>ANSI colors in the default console transport. <code>FORCE_COLOR</code> overrides the default (<code>0</code>/<code>false</code> disables)</td>
            </tr>
            <tr>
              <td><code>transports</code></td>
              <td><code>Transport[]</code></td>
              <td><code>{'[consoleTransport({ colors, format, timestamp })]'}</code></td>
              <td>Output destinations</td>
            </tr>
            <tr>
              <td><code>context</code></td>
              <td><code>{'Record<string, unknown>'}</code></td>
              <td><code>{'{}'}</code></td>
              <td>Fields added to every entry</td>
            </tr>
            <tr>
              <td><code>sync</code></td>
              <td><code>{'Partial<Record<LogLevelName, boolean>>'}</code></td>
              <td><code>{'{ error: true, fatal: true }'}</code></td>
              <td>Levels written synchronously (queued behind writes still in flight, so lines keep call order)</td>
            </tr>
            <tr>
              <td><code>plugins</code></td>
              <td><code>{'Plugin<LogContext>[]'}</code></td>
              <td><code>[]</code></td>
              <td>Plugins installed after the core plugins</td>
            </tr>
            <tr>
              <td><code>name</code></td>
              <td><code>string</code></td>
              <td><code>undefined</code></td>
              <td>When set, added to every entry as <code>name</code></td>
            </tr>
            <tr>
              <td><code>format</code></td>
              <td><code>'json' | 'pretty' | 'auto'</code></td>
              <td><code>'auto'</code></td>
              <td>Default console output: <code>'json'</code> lines, <code>'pretty'</code> lines, or <code>'auto'</code> (pretty when colors are on, JSON otherwise)</td>
            </tr>
            <tr>
              <td><code>timestamp</code></td>
              <td><code>boolean</code></td>
              <td><code>true</code></td>
              <td><code>false</code> hides the time in the default console output; entries still carry <code>time</code></td>
            </tr>
            <tr>
              <td><code>source</code></td>
              <td><code>boolean</code></td>
              <td><code>false</code></td>
              <td>Adds the caller's <code>file</code> and <code>line</code> (V8 runtimes: Node.js, Chromium)</td>
            </tr>
            <tr>
              <td><code>redact</code></td>
              <td><code>string[]</code></td>
              <td><code>[]</code></td>
              <td>Fields masked with <code>[REDACTED]</code> in every entry (see <a href="/docs/structured">Structured Logging</a>)</td>
            </tr>
            <tr>
              <td><code>buffer</code></td>
              <td><code>{'{ size?: number; flushInterval?: number }'}</code></td>
              <td><code>undefined</code></td>
              <td>Batches non-sync entries; written when full, every <code>flushInterval</code> ms, before error/fatal, on <code>flush()</code>/<code>close()</code> and at exit</td>
            </tr>
          </tbody>
        </table>

        <h2>Logger Methods</h2>
        <p>Signatures as declared by the <code>Logger</code> type.</p>

        <h3>Logging Methods</h3>
        <CodeBlock
          code={`interface Logger {
  trace(msg: string): void;
  trace(obj: object, msg?: string): void;
  debug(msg: string): void;
  debug(obj: object, msg?: string): void;
  info(msg: string): void;
  info(obj: object, msg?: string): void;
  warn(msg: string): void;
  warn(obj: object, msg?: string): void;
  error(msg: string): void;
  error(obj: object, msg?: string): void;
  error(err: Error, msg?: string): void;
  fatal(msg: string): void;
  fatal(obj: object, msg?: string): void;
  fatal(err: Error, msg?: string): void;
}`}
          language="typescript"
        />

        <h3>Context Methods</h3>
        <CodeBlock
          code={`interface Logger {
  // Child logger with additional bindings
  child(bindings: Record<string, unknown>): Logger;

  // Child logger whose entries carry correlationId (random UUID if omitted)
  withCorrelation(id?: string): Logger;
}`}
          language="typescript"
        />

        <h3>Timing Methods</h3>
        <p>Durations are logged at <code>debug</code> level with <code>label</code> and <code>duration</code> fields.</p>
        <CodeBlock
          code={`interface Logger {
  // Start a named timer
  time(label: string): void;

  // End the timer and log its duration
  timeEnd(label: string): void;

  // Run fn and log how long it took
  timeAsync<T>(label: string, fn: () => Promise<T>): Promise<T>;

  // Start a timer; call the returned function to log the duration
  startTimer(label: string): () => void;
}`}
          language="typescript"
        />

        <h3>Event Methods</h3>
        <CodeBlock
          code={`interface Logger {
  // Events: 'log', 'log:trace' ... 'log:fatal', 'flush', 'close',
  // and 'error' ({ transport, error, entry? }) for transport failures
  on<K extends keyof LogEvents>(event: K, handler: (payload: LogEvents[K]) => void): Unsubscribe;
}`}
          language="typescript"
        />

        <h3>Plugin Methods</h3>
        <CodeBlock
          code={`interface Logger {
  // Register a plugin (returns the logger)
  use(plugin: Plugin<LogContext>): this;

  // Unregister a plugin by name (true if it was registered)
  unregister(name: string): boolean;

  // Check if plugin exists
  hasPlugin(name: string): boolean;

  // List all registered plugins
  listPlugins(): Plugin<LogContext>[];
}`}
          language="typescript"
        />

        <h3>Level Methods</h3>
        <CodeBlock
          code={`interface Logger {
  // Set minimum log level
  setLevel(level: LogLevelName): void;

  // Get current log level
  getLevel(): LogLevelName;

  // Check if a level is enabled
  isLevelEnabled(level: LogLevelName): boolean;
}`}
          language="typescript"
        />

        <h3>Lifecycle Methods</h3>
        <CodeBlock
          code={`interface Logger {
  // Flush every transport that buffers (e.g. httpTransport)
  flush(): Promise<void>;

  // Flush, close transports and plugins; later log calls are ignored
  close(): Promise<void>;

  // Same as close()
  destroy(): Promise<void>;
}`}
          language="typescript"
        />

        <h2>Types</h2>
        <CodeBlock
          code={`type LogLevelName = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';

enum LogLevel { Trace = 10, Debug = 20, Info = 30, Warn = 40, Error = 50, Fatal = 60 }

interface LogEntry {
  level: LogLevel;
  levelName: LogLevelName;
  time: number;
  msg: string;
  [key: string]: unknown;
  correlationId?: string;
  duration?: number;
  err?: { message: string; stack?: string; name: string; code?: string };
}

interface Transport {
  name: string;
  write(entry: LogEntry): MaybePromise<void>;
  writeSync?(entry: LogEntry): void;
  flush?(): MaybePromise<void>;
  close?(): MaybePromise<void>;
  supports?(env: 'node' | 'browser'): boolean;
}

// From @oxog/types
interface Plugin<TContext = unknown> {
  readonly name: string;
  readonly version: string;
  readonly dependencies?: readonly string[];
  install(kernel: Kernel<TContext>): void;
  onInit?(context: TContext): MaybePromise<void>;
  onDestroy?(): MaybePromise<void>;
  onError?(error: Error): void;
}`}
          language="typescript"
        />
      </div>
    </div>
  );
}

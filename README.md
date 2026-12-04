# @oxog/log

[![npm version](https://img.shields.io/npm/v/@oxog/log.svg)](https://www.npmjs.com/package/@oxog/log)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.0+-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-18+-green.svg)](https://nodejs.org/)

Structured, plugin-based logging for Node.js and browsers, built on a micro-kernel: JSON or pretty console output, redaction, child loggers and swappable transports.

Part of the [@oxog ecosystem](https://github.com/ersinkoc).

## Features

- **Six Log Levels**: trace, debug, info, warn, error, fatal
- **Structured Logging**: Attach metadata objects to log entries
- **Child Loggers**: Create scoped loggers with bound context
- **Correlation ID**: Track requests across async operations
- **Source Location**: Capture file and line number
- **Performance Timing**: Built-in time/timeEnd utilities
- **Redaction**: Mask sensitive fields from output
- **Multiple Formats**: JSON, Pretty, Auto (pretty on a color terminal, JSON when piped)
- **Multiple Transports**: Console, Stream, File, HTTP, localStorage
- **Hybrid Sync/Async**: Level-based synchronization with buffering
- **Browser Support**: Console transport uses the matching `console` method with `%c` level styles
- **Zero Config**: Works out of the box with sensible defaults
- **TypeScript First**: Full type safety and IntelliSense support

## Installation

```bash
npm install @oxog/log
```

## Quick Start

```typescript
import { createLogger } from '@oxog/log';

const log = createLogger({ name: 'my-app' });

// Simple logging
log.info('Server started');

// Structured logging with data
log.info({ port: 3000, env: 'production' }, 'Listening');

// Child loggers with context
const dbLog = log.child({ module: 'database' });
dbLog.info('Connected to database');
```

## Log Levels

```typescript
log.trace('Detailed debugging');   // 10
log.debug('Debug information');    // 20
log.info('Informational');         // 30
log.warn('Warning');               // 40
log.error('Error occurred');       // 50
log.fatal('Fatal error');          // 60
```

## Examples

### Child Loggers

```typescript
const dbLog = log.child({ module: 'database' });
dbLog.info('Connected');

const queryLog = dbLog.child({ operation: 'select' });
queryLog.debug('Executing query');
```

### Correlation ID

```typescript
const reqLog = log.withCorrelation('req-abc-123');
reqLog.info('Request received');
reqLog.info('Processing');
reqLog.info('Response sent');

// Without an ID: a UUID, or correlationPlugin({ prefix, generator }) when installed
const autoLog = log.withCorrelation();
```

### Performance Timing

```typescript
log.time('db-query');
await database.query('SELECT * FROM users');
log.timeEnd('db-query');

// Or use startTimer for more control
const end = log.startTimer('api-call');
await fetch('/api/data');
end();
```

`timeEnd()` and the function returned by `startTimer()` write one **debug** entry with
`label`, `duration` (ms) and the message `db-query: 12.34ms`, so the default `info`
level hides it; use `createLogger({ level: 'debug' })` to see it.

### Redaction

```typescript
const log = createLogger({
  redact: ['password', 'token', 'creditCard']
});

log.info({ user: 'john', password: 'secret123' });
// {"user":"john","password":"[REDACTED]","level":30,"levelName":"info","time":...,"msg":""}
```

A bare name (`'password'`) is masked at any depth, including inside arrays. Dotted
paths (`'user.token'`) start at the entry root, look through arrays and accept `*` /
`[*]` wildcards (`'headers.*'`, `'items[*].secret'`). Keys are compared
case-insensitively. Redaction happens before `log` events and every transport see
the entry; your objects are not modified.

### Multiple Transports

```typescript
import { createLogger, consoleTransport, fileTransport } from '@oxog/log';

const log = createLogger({
  transports: [
    consoleTransport({ colors: true }),
    fileTransport({
      path: './logs/app.log',
      rotate: '1d',
      maxFiles: 7
    })
  ]
});
```

### Output Formats

```typescript
// One JSON object per line
const jsonLog = createLogger({ format: 'json' });

// Human-readable line: [12:00:00] INFO  Listening {"port":3000}
const prettyLog = createLogger({ format: 'pretty' });

// Default: pretty when colors are on, JSON otherwise
const autoLog = createLogger({ format: 'auto' });
```

Colors default to on only when stdout is a TTY and `NO_COLOR` is not set;
`FORCE_COLOR` (`0`/`false` to disable) overrides both, and `colors: true|false`
overrides everything. So `node app.js | jq` gets plain JSON lines by default.
`format`, `colors` and `timestamp: false` configure the default console
transport; transports you pass in `transports` keep their own options.

### Error Handling

```typescript
import { ensureError } from '@oxog/log';

try {
  const data = await fetchData();
} catch (error) {
  // A caught value is `unknown` in strict TypeScript; ensureError() makes it an Error
  log.error(ensureError(error), 'Failed to fetch data');
}

log.fatal(new Error('Cannot start'), 'Server error');
```

### Level Filtering

```typescript
const log = createLogger({ level: 'warn' });

log.info('This will NOT appear');  // Below minimum level
log.warn('This WILL appear');

// Dynamic level change
log.setLevel('debug');
log.info('Now this appears');
```

### Source Location

```typescript
const log = createLogger({ source: true });

log.info('Debug me');
// {"level":30,"levelName":"info","time":...,"msg":"Debug me","file":"server.ts","line":42}
```

Uses V8 stack traces (Node.js, Chromium); elsewhere no location is added.
`sourcePlugin({ depth, includeColumn, includeFullPath })` does the same with options.

## Plugin System

```typescript
import { createLogger, redactPlugin, sourcePlugin } from '@oxog/log';

const log = createLogger({
  plugins: [
    redactPlugin(['apiKey', 'secret']),
    sourcePlugin()
  ]
});
```

### Custom Plugin

The `Plugin` interface comes from `@oxog/types`. `@oxog/log` bundles it and installs no dependencies, so add it as a dev dependency for its types: `npm install -D @oxog/types`.

```typescript
import type { Plugin } from '@oxog/types';

const myPlugin: Plugin = {
  name: 'myPlugin',
  version: '1.0.0',
  install(kernel) {
    // Custom logic
  }
};

log.use(myPlugin);
```

## Browser Usage

```typescript
import { createLogger } from '@oxog/log';

const log = createLogger();

log.info('Hello from browser!');   // console.info with %c level style
log.warn('Careful!');              // console.warn
log.error('Something went wrong'); // console.error

const child = log.child({ component: 'Auth' });
child.info('Checking token');      // extra fields passed as an object
```

`browserPlugin()` is deprecated and has no effect on output.

## Transport Error Handling

```typescript
// Listen for transport failures
log.on('error', ({ transport, error, entry }) => {
  console.error(`Transport ${transport} failed:`, error.message);
  // Optionally alert ops team or use fallback
});
```

Errors thrown by your callbacks: a transport whose `write()`, `flush()` or `close()` throws or rejects is reported on
the `error` event above (in Node also on stderr; in a browser with no `error` listener, with `console.error`) and keeps
receiving entries. An event listener (`log.on(...)`) that throws, and a plugin `onDestroy` that fails when the plugin
has no `onError`, are logged with `console.error` (prefix `[@oxog/log]`).

## Sync vs Async Logging

```typescript
const log = createLogger({
  // fatal and error are sync by default (written before process exit)
  sync: {
    fatal: true,  // default
    error: true,  // default
    warn: false,
    info: false,
    debug: false,
    trace: false,
  }
});

// Fatal logs are written synchronously by transports that have writeSync()
// (console, file), so they survive an immediate process.exit()
process.on('uncaughtException', (err) => {
  log.fatal(err, 'Uncaught exception');
  process.exit(1);
});
```

Lines stay in call order: before writing a sync entry, the file transport writes the
lines still pending from earlier calls (the console transport writes every line
immediately). Custom transports keep that order only if their `writeSync()` does the
same; otherwise it is best effort.

### Buffering

```typescript
const log = createLogger({ buffer: { size: 100, flushInterval: 1000 } });
```

Non-sync entries are held and written in order when 100 are buffered, every second,
before any error/fatal entry, on `flush()` / `close()`, and at process exit.

## Efficient Redaction

```typescript
import { stringifyWithRedaction } from '@oxog/log';

// More efficient than redactFields + JSON.stringify for large objects
const json = stringifyWithRedaction(
  largeObject,
  ['password', 'token', 'headers.authorization']
);
```

## Graceful Shutdown

```typescript
// Write buffered entries and wait for pending writes
await log.flush();

// Cleanup and destroy (also flushes buffer)
await log.close();
```

## API Reference

### createLogger(options?)

Creates a new logger instance.

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `name` | `string` | — | Adds a `name` field to every entry when set |
| `level` | `LogLevelName` | `'info'` | Minimum log level |
| `format` | `'json' \| 'pretty' \| 'auto'` | `'auto'` | Default console output; auto = pretty when colored |
| `colors` | `boolean` | TTY && !NO_COLOR | ANSI colors (FORCE_COLOR overrides the default) |
| `timestamp` | `boolean` | `true` | Show the time in default console output |
| `transports` | `Transport[]` | `[consoleTransport()]` | Output destinations |
| `redact` | `string[]` | `[]` | Fields to mask in every entry |
| `source` | `boolean` | `false` | Add caller `file` and `line` |
| `sync` | `Partial<Record<LogLevelName, boolean>>` | `{ error: true, fatal: true }` | Levels written synchronously |
| `buffer` | `{ size?, flushInterval? }` | — | Batch non-sync entries |
| `context` | `object` | `{}` | Static context |
| `plugins` | `Plugin[]` | `[]` | Plugins to load |

### Logger Methods

#### Logging
- `trace(msg)` / `trace(obj, msg)` - Trace level
- `debug(msg)` / `debug(obj, msg)` - Debug level
- `info(msg)` / `info(obj, msg)` - Info level
- `warn(msg)` / `warn(obj, msg)` - Warn level
- `error(msg)` / `error(obj, msg)` / `error(err, msg)` - Error level
- `fatal(msg)` / `fatal(obj, msg)` / `fatal(err, msg)` - Fatal level

#### Context
- `child(context)` - Create child logger with additional context
- `withCorrelation(id)` - Create logger with correlation ID

#### Timing
- `time(label)` - Start a timer
- `timeEnd(label)` - End timer and log duration
- `startTimer(label)` - Returns stop function

#### Plugin Management
- `use(plugin)` - Register plugin
- `unregister(name)` - Unregister plugin
- `hasPlugin(name)` - Check if plugin exists
- `listPlugins()` - List all plugins

#### Lifecycle
- `flush()` - Write buffered entries and wait for pending writes
- `close()` - Cleanup and close transports

#### Level Management
- `setLevel(level)` - Set minimum level
- `getLevel()` - Get current level
- `isLevelEnabled(level)` - Check if level is enabled

## Documentation

For detailed documentation, see the [docs](./docs) folder:

- [Specification](./docs/SPECIFICATION.md) - Full API specification
- [Implementation](./docs/IMPLEMENTATION.md) - Implementation details
- [Tasks](./docs/TASKS.md) - Development tasks

## Contributing

Contributions are welcome! Please read our contributing guidelines before submitting a PR.

## License

MIT - see [LICENSE](./LICENSE) for details.

## Author

Ersin Koc - [@ersinkoc](https://github.com/ersinkoc)

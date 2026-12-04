# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed
- A plugin `onDestroy` that threw or rejected was silently ignored: `unregister()` dropped the error without calling the plugin's `onError`, and `close()` dropped it when the plugin had no `onError`. It now goes to the plugin's `onError`, or to `console.error` (prefix `[@oxog/log]`) when the plugin has none.
- An event listener (`log.on('log', ...)` and other events) that threw was passed to the `error` listeners as a bare `Error`, so a listener written for the documented `{ transport, error, entry }` payload saw `error` as `undefined`. Listener errors are now logged with `console.error` (prefix `[@oxog/log]`) and the `error` event only carries transport failures.
- In the browser, a transport failure with no `error` listener was dropped silently (the stderr fallback only exists in Node). It is now logged with `console.error`.

## [1.3.3] - 2026-12-04

### Security
- `redactFields()` / `createRedactor()` looked up path segments with `in`, which also matches inherited members, so a path such as `__proto__.toString` stepped into `Object.prototype` and replaced a built-in for every object in the process. Paths now only follow an object's own keys.

### Fixed
- `redactFields()`, `createRedactor()` and `autoRedact()` copied an own `__proto__` key (as `JSON.parse` creates for a payload such as a request body) by assignment, which made it the copy's prototype instead of a field: the key disappeared from the result, its contents were readable through the prototype (`autoRedact(data).password` returned the unredacted value), and a root-level path could match them. Such keys are now copied as ordinary fields and redacted like any other.

## [1.3.2] - 2026-12-03

### Security
- The `redact` option (and `redactPlugin`) checked an object's own properties, but transports serialize objects that define `toJSON()` (model instances, some error classes) through that method. A secret exposed only by `toJSON()` was written to the log unredacted. Redaction now applies to what `toJSON()` returns; objects in which nothing matches are passed to transports unchanged.

### Fixed
- `logger.unregister('buffer')` left the buffer plugin's flush interval running; installing the buffer plugin again then replaced the timer id, so the first interval was never cleared, not even by `close()`. `logger.unregister()` now runs the plugin's `onDestroy()` (the logger's kernel is never initialised, so the kernel skipped it), and the buffer plugin's `onDestroy()` stops its flush interval.

## [1.3.1] - 2026-12-02

### Documentation
- README: the Error Handling example did not compile under strict TypeScript (`catch (error)` gives `unknown`, which `log.error()` does not accept); it now passes `ensureError(error)`. The Performance Timing section now says that `timeEnd()` and `startTimer()` log at debug level, so the default `info` level hides them.

### Internal
- Every README example now runs verbatim in `tests/readme/readme-examples.test.ts` (output checked as JSON, and as ANSI-stripped text with colors on/off under `NO_COLOR` / `FORCE_COLOR`); a drift guard fails when a README block changes without the test.

## [1.3.0] - 2026-12-02

### Fixed
- `logger.error(err)` (and `fatal`) wrote only the error's `name`, `message` and `stack`; `code`, `cause` and custom fields such as `statusCode` were dropped, although the `err` type declares `code`. `err` now also holds the error's own enumerable fields, `code` (even when not enumerable) and `cause`, serialized the same way when it is an Error, so a whole cause chain is kept; an error that reappears in its own chain is written as `"[Circular]"`, and a throwing getter as `"[Getter threw: ...]"`. The `err` type gained `cause` and an index signature.
- `fileTransport()`: two rotations in the same millisecond produced the same rotated file name, so the second rename overwrote the first rotated file and its lines were lost. A counter is added instead (`app.<timestamp>-1.log`), and `maxFiles` prunes those names too.
- Pretty output (`format: 'pretty'`, `formatPretty()`) showed only the error's stack, so the `code` and `cause` now kept in `err` were visible only in JSON. Below the stack it now prints `code: <code>` and one compact `Caused by: Name: message [code]` line per cause (a repeated cause as `[Circular]`, at most 10).

### Changed
- The bundled `@oxog/pigment` is 1.3.0 (was 1.1.1). Log still bundles the full instance because `LogContext.pigment` is typed as the full chainable `Pigment`.

### Internal
- Test coverage now includes `logger.ts`, the file and stream transports and the format and redaction utilities (they were excluded from the 100% thresholds); unreachable fallbacks found on the way were removed.

## [1.2.1] - 2026-12-02

### Fixed
- `fileTransport()` rotation no longer deletes unrelated files. Pruning old rotations (`maxFiles`) removed every file in the log directory whose name started with the log's base name, so with `path: 'logs/app.log'` files such as `app-config.json` or `application.ts` were deleted; for a path without an extension (`'logs/app'`) it matched every file in the directory, and the rotated files were written to the current working directory as `.<timestamp>` instead of next to the log. Only the transport's own rotated files (`<name>.<timestamp><ext>`, optionally `.gz`) are pruned now, and an extension-less log rotates to `logs/app.<timestamp>`.
- A Map, Set or Error that contains itself (`map.set('self', map)`, `err.self = err`) made JSON serialization overflow the stack, so the whole log line was lost (and `safeStringify()` / `stringifyWithRedaction()` threw `RangeError`). The reference is written as `"[Circular]"`, as for plain objects.
- `streamTransport()`: a stream error (for example `EPIPE`, or a file stream that cannot be opened) was thrown as an uncaught exception and crashed the process, because the transport listened for `'error'` only while closing. Failures are now reported through the rejected write and the logger's `error` event, and later writes name the original error. `close()` on a stream that has already failed or finished no longer waits forever for a `'finish'` event that never comes; it resolves, or rejects with the stream's error.

## [1.2.0] - 2026-12-02

### Changed
- No runtime dependencies: `@oxog/plugin`, `@oxog/emitter`, `@oxog/pigment` and `@oxog/types` are bundled into the build, JavaScript and type declarations alike, so installing `@oxog/log` installs nothing else. The bundled versions are the current releases (`@oxog/plugin` 1.1.1, `@oxog/emitter` 1.2.1, `@oxog/pigment` 1.1.1, `@oxog/types` 1.1.2), the same ones a fresh install of 1.1.1 resolved to. The public API is unchanged, and Log's declarations now contain the types they used from those packages.
- Bundled classes are separate copies, which matters only when you mix Log with those packages directly:
  - `LogContext.emitter` is typed with Log's own copy of the `Emitter` class. Because that class has private members, an `Emitter` from `@oxog/emitter` and Log's are not assignable to each other in TypeScript (and `instanceof Emitter` from `@oxog/emitter` is false at runtime). Use the emitter through `context.emitter` / `logger.on()` rather than mixing the two.
  - Errors thrown by the bundled plugin kernel (for example, registering a plugin name twice) are instances of a bundled copy of `PluginError`, so `instanceof` against `PluginError` (or `isPluginError()`) from `@oxog/types` is false for them; check `error.name === 'PluginError'` or `error.code === 'PLUGIN_ERROR'`. Log's own `PluginError` export is unaffected.
  - `@oxog/types` is no longer installed with Log. Custom plugins that import `Plugin` from `@oxog/types` (as the README shows) need it as a dev dependency: `npm install -D @oxog/types`. The interfaces are structural, so such plugins work with `logger.use()` as before.
- `@oxog/log/package.json` is exported.

### Added
- TypeScript projects using `moduleResolution: "node"` (node10) now find the types of `@oxog/log/plugins` and `@oxog/log/transports` (`typesVersions`).

### Internal
- Tooling: adopted oxog-standard (TypeScript 5.9 with `noUncheckedIndexedAccess`, the shared ESLint config, the managed package check with publint, attw, packed-archive type fixtures and a smoke test that no @oxog package is installed or imported, the managed CI and tag-triggered publish workflows; the separate package.yml workflow is replaced by ci.yml).

## [1.1.1] - 2026-12-01

### Fixed
- **Security:** the `redact` option and `redactPlugin()` did not redact anything; secrets were written as-is. Every entry is now redacted before `log` events and every transport (console, file, stream, HTTP, localStorage, custom) see it. A bare name (`'password'`) is masked at any depth, including inside arrays; dotted paths (`'user.token'`) start at the entry root, look through arrays and accept `*` / `[*]` wildcards and numeric indices. Keys are compared case-insensitively, and the objects you log are not modified. `redactPlugin()` also accepts an array of paths, as the README showed.
- The `format` option was ignored and console output depended only on `colors`, which defaulted to `true`, so piped output and `NO_COLOR` still got ANSI codes. `format: 'json' | 'pretty'` now works, and `colors` defaults to on only when stdout is a TTY and `NO_COLOR` is not set (`FORCE_COLOR` overrides; `0`/`false` disables). The default `'auto'` format is pretty when colors are on and JSON otherwise, so `colors: true|false` behaves as before. `consoleTransport()` gained a `format` option.
- `name` is added to every entry when set (it was never written).
- `timestamp: false` now removes the time from the default console output (pretty and JSON lines). Entries passed to transports and events still carry `time`.
- `source: true` and `sourcePlugin({ depth, includeColumn, includeFullPath })` now add the caller's `file` and `line` (and `column`) on V8 runtimes.
- `withCorrelation()` without an ID now uses the installed `correlationPlugin({ prefix, generator })`, per logger, instead of always generating a UUID.
- The `buffer` option and `bufferPlugin()` now buffer entries: they are written when `size` is reached, every `flushInterval` ms, before any sync-level (error/fatal) entry, on `flush()` / `close()`, and at process exit. Child loggers share their parent's buffer. The interval timer no longer keeps the process alive.
- `kernel.on('log')` (and the other log events) inside a plugin never fired; events are now emitted on the plugin kernel as well as the logger.
- Colored (pretty) console output hid `correlationId`, `duration` and `name`; they are shown with the other extra fields, and the source location includes the column when present.
- error/fatal entries were written synchronously ahead of earlier info/warn entries still being written, so lines appeared out of order with `fileTransport`. The file transport now buffers lines in memory and writes them in batches; `writeSync()` (used for error/fatal) first writes the lines still pending, so order is kept and `info('a'); fatal('b'); process.exit(1)` leaves both lines in the file. `flush()` also waits for writes in flight. For custom transports the order of mixed sync/async lines is best effort unless their `writeSync()` drains pending data first.
- `fileTransport` `flush()` (called by `flush()` and `close()`) failed with "writeStream.flush is not a function" on current Node.js versions.
- `stringifyWithRedaction`, documented in the README, is now exported from `@oxog/log`.

### Deprecated
- `browserPlugin()` has no effect on logger output (browser output comes from the console transport); it is kept for compatibility.

### Changed
- package.json description no longer claims "blazing fast".

## [1.1.0] - 2026-11-30

### Fixed
- Plugins, transports and error classes imported from `@oxog/log/plugins` or `@oxog/log/transports` were separate copies of those exported from `@oxog/log`, so module state (buffers, timers) and `instanceof` checks did not carry across entry points. All entry points now share one copy.
- `@oxog/plugin` is no longer bundled into the package; it is a regular dependency again now that it ships CommonJS.
- `listPlugins()` returns an empty list after `close()` / `destroy()`.

### Changed
- Depends on `@oxog/emitter` 1.2, `@oxog/pigment` 1.1, `@oxog/plugin` 1.1 and `@oxog/types` 1.1.2 (Node-compatible `FORCE_COLOR`/`NO_COLOR` handling, error logging for unhandled emitter errors).
- Tests run against the real `@oxog/*` packages instead of hand-written mocks, and are linted.

## [1.0.2] - 2026-11-30

### Fixed

- Ship matching ESM and CommonJS declarations for the root, plugins and transports.
- Select transports using the actual Node.js or browser runtime.
- Use the kernel public API for plugin queries and await cleanup.

## [1.0.0] - 2026-01-16

### Added

- Initial release of @oxog/log
- Six log levels: trace, debug, info, warn, error, fatal
- Structured logging with metadata objects
- Child loggers with inherited context
- Correlation ID support for request tracking
- Source location tracking (file, line, column)
- Performance timing utilities (time/timeEnd, startTimer)
- Sensitive field redaction
- Multiple output formats: JSON, Pretty, Auto
- Multiple transports:
  - Console transport with color support
  - File transport with rotation and compression
  - Stream transport for custom streams
  - HTTP transport for remote logging
  - localStorage transport for browser persistence
- Plugin system with micro-kernel architecture
- Built-in plugins:
  - Level plugin (log level filtering)
  - Format plugin (output formatting)
  - Timestamp plugin (time tracking)
  - Redact plugin (sensitive data masking)
  - Source plugin (source location)
  - Timing plugin (performance measurement)
  - Correlation plugin (request tracking)
  - Buffer plugin (log buffering)
  - Browser plugin (DevTools integration)
- Full TypeScript support with type definitions
- Browser and Node.js compatibility
- 100% test coverage on testable code
- Comprehensive error handling with custom error types

### Dependencies

- @oxog/types ^1.0.0
- @oxog/plugin ^1.0.0
- @oxog/pigment ^1.0.0
- @oxog/emitter ^1.0.0

## [1.0.1] - 2026-01-25

### Fixed

- **Sync logging now truly blocks** - Added `writeSync` method to Transport interface. Fatal and error logs now use synchronous writes to ensure they are written before process exit.
- **Transport errors are no longer silently swallowed** - Added `error` event to LogEvents. Transport failures now emit events and write to stderr as fallback.
- **Circular reference handling in formatJson** - `formatJson` now uses `safeStringify` internally to handle circular references without throwing.
- **Buffer flush on close** - Logger properly flushes internal buffer and stops flush interval timer on close.

### Added

- `Transport.writeSync(entry)` - Optional synchronous write method for transports
- `TransportErrorPayload` type for error events
- `LogEvents.error` event for transport failure notifications
- `stringifyWithRedaction(obj, paths)` - Efficient redaction during JSON serialization without deep cloning
- `createRedactingReplacer(paths)` - Create JSON replacer function for streaming redaction

### Changed

- `formatJson` now uses `safeStringify` internally for circular reference safety
- Console transport implements `writeSync` using `process.stdout/stderr.write`
- File transport implements `writeSync` using `fs.appendFileSync`
- Buffer plugin's `flushBufferSync` now prefers `writeSync` when available

### Performance

- New `stringifyWithRedaction` function is more efficient than `redactFields + JSON.stringify` for large objects as it avoids deep cloning

## [Unreleased]

### Planned

- Performance benchmarks
- Additional transport plugins
- Log aggregation utilities
- Custom formatter support

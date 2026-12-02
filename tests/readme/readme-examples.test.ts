/* eslint-disable @typescript-eslint/no-unused-vars -- README examples declare values (data, kernel, entry, ...) they do not use */
/**
 * README examples, verbatim. Every ```typescript block of README.md is
 * reproduced below between `README` markers (imports omitted: they are hoisted
 * to the top of this file) and run against the source, with the values a
 * block assumes (`log`, `database`, `fetchData`, ...) set up around it. The
 * drift guard at the bottom fails when the README changes without this file.
 *
 * Console output is captured from process.stdout/stderr. Colored output is
 * checked as ANSI-stripped text plus the presence or absence of escape codes,
 * under NO_COLOR and FORCE_COLOR as the README describes.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Plugin } from '@oxog/types';
import {
  createLogger,
  consoleTransport,
  ensureError,
  fileTransport,
  redactPlugin,
  sourcePlugin,
  stringifyWithRedaction,
} from '../../src/index.js';
import type { Logger, Transport } from '../../src/index.js';

// vitest runs from the package root
const readmePath = resolve(process.cwd(), 'README.md');
const thisFile = resolve(process.cwd(), 'tests/readme/readme-examples.test.ts');

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const strip = (text: string): string => text.replace(ANSI, '');
const hasAnsi = (text: string): boolean => text.replace(ANSI, '') !== text;
const json = (line: string): Record<string, unknown> => JSON.parse(line);
const withoutTime = (line: string): string => line.replace(/"time":\d+/, '"time":...');
const TIME = '\\[\\d\\d:\\d\\d:\\d\\d\\]';

type ColorMode = 'NO_COLOR' | 'FORCE_COLOR';

/** Environment as in `NO_COLOR=1 node app.js` or `FORCE_COLOR=1 node app.js`. */
function colorMode(mode: ColorMode): void {
  if (mode === 'NO_COLOR') {
    vi.stubEnv('FORCE_COLOR', undefined);
    vi.stubEnv('NO_COLOR', '1');
  } else {
    vi.stubEnv('NO_COLOR', undefined);
    vi.stubEnv('FORCE_COLOR', '1');
  }
}

/** Lines written to stdout / stderr while the spies are installed. */
function captureOutput(): { stdout: () => string[]; stderr: () => string[] } {
  const out: string[] = [];
  const err: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    err.push(String(chunk));
    return true;
  });
  const lines = (chunks: string[]) => chunks.join('').split('\n').filter(Boolean);
  return { stdout: () => lines(out), stderr: () => lines(err) };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('README examples', () => {
  it.each<ColorMode>(['NO_COLOR', 'FORCE_COLOR'])('Quick Start (%s)', (mode) => {
    colorMode(mode);
    const output = captureOutput();
    // README:begin
    const log = createLogger({ name: 'my-app' });

    // Simple logging
    log.info('Server started');

    // Structured logging with data
    log.info({ port: 3000, env: 'production' }, 'Listening');

    // Child loggers with context
    const dbLog = log.child({ module: 'database' });
    dbLog.info('Connected to database');
    // README:end
    const lines = output.stdout();
    if (mode === 'NO_COLOR') {
      // Not a color terminal: one JSON object per line
      expect(lines.map(withoutTime)).toEqual([
        '{"name":"my-app","level":30,"levelName":"info","time":...,"msg":"Server started"}',
        '{"name":"my-app","port":3000,"env":"production","level":30,"levelName":"info","time":...,"msg":"Listening"}',
        '{"name":"my-app","module":"database","level":30,"levelName":"info","time":...,"msg":"Connected to database"}',
      ]);
      expect(lines.some(hasAnsi)).toBe(false);
    } else {
      // Colors on: the pretty line
      expect(lines.every(hasAnsi)).toBe(true);
      expect(lines.map(strip)).toEqual([
        expect.stringMatching(new RegExp(`^${TIME} INFO  Server started \\{"name":"my-app"\\}$`)),
        expect.stringMatching(
          new RegExp(
            `^${TIME} INFO  Listening \\{"name":"my-app","port":3000,"env":"production"\\}$`
          )
        ),
        expect.stringMatching(
          new RegExp(`^${TIME} INFO  Connected to database \\{"name":"my-app","module":"database"\\}$`)
        ),
      ]);
    }
    expect(output.stderr()).toEqual([]);
  });

  it('Log Levels', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    const log = createLogger({ level: 'trace' });
    // README:begin
    log.trace('Detailed debugging');   // 10
    log.debug('Debug information');    // 20
    log.info('Informational');         // 30
    log.warn('Warning');               // 40
    log.error('Error occurred');       // 50
    log.fatal('Fatal error');          // 60
    // README:end
    const entries = [...output.stdout(), ...output.stderr()].map(json);
    expect(entries.map((e) => [e.levelName, e.level, e.msg])).toEqual([
      ['trace', 10, 'Detailed debugging'],
      ['debug', 20, 'Debug information'],
      ['info', 30, 'Informational'],
      ['warn', 40, 'Warning'],
      ['error', 50, 'Error occurred'],
      ['fatal', 60, 'Fatal error'],
    ]);
    // error and fatal go to stderr
    expect(output.stderr().map(json).map((e) => e.levelName)).toEqual(['error', 'fatal']);
  });

  it('Child Loggers', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    const log = createLogger({ level: 'debug' });
    // README:begin
    const dbLog = log.child({ module: 'database' });
    dbLog.info('Connected');

    const queryLog = dbLog.child({ operation: 'select' });
    queryLog.debug('Executing query');
    // README:end
    expect(output.stdout().map(withoutTime)).toEqual([
      '{"module":"database","level":30,"levelName":"info","time":...,"msg":"Connected"}',
      '{"module":"database","operation":"select","level":20,"levelName":"debug","time":...,"msg":"Executing query"}',
    ]);
  });

  it('Correlation ID', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    const log = createLogger();
    // README:begin
    const reqLog = log.withCorrelation('req-abc-123');
    reqLog.info('Request received');
    reqLog.info('Processing');
    reqLog.info('Response sent');

    // Without an ID: a UUID, or correlationPlugin({ prefix, generator }) when installed
    const autoLog = log.withCorrelation();
    // README:end
    autoLog.info('auto');
    const entries = output.stdout().map(json);
    expect(entries.slice(0, 3).map((e) => [e.correlationId, e.msg])).toEqual([
      ['req-abc-123', 'Request received'],
      ['req-abc-123', 'Processing'],
      ['req-abc-123', 'Response sent'],
    ]);
    expect(entries[3]?.correlationId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
  });

  it('Performance Timing', async () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    const database = { query: vi.fn((_sql: string) => Promise.resolve([])) };
    const fetch = vi.fn((_url: string) => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetch);
    // timeEnd() and startTimer() log at debug level (see the README note)
    const log = createLogger({ level: 'debug' });
    // README:begin
    log.time('db-query');
    await database.query('SELECT * FROM users');
    log.timeEnd('db-query');

    // Or use startTimer for more control
    const end = log.startTimer('api-call');
    await fetch('/api/data');
    end();
    // README:end
    expect(database.query).toHaveBeenCalledWith('SELECT * FROM users');
    expect(fetch).toHaveBeenCalledWith('/api/data');
    const entries = output.stdout().map(json);
    expect(entries).toEqual([
      expect.objectContaining({
        levelName: 'debug',
        label: 'db-query',
        duration: expect.any(Number),
        msg: expect.stringMatching(/^db-query: \d+\.\d\dms$/),
      }),
      expect.objectContaining({
        levelName: 'debug',
        label: 'api-call',
        duration: expect.any(Number),
        msg: expect.stringMatching(/^api-call: \d+\.\d\dms$/),
      }),
    ]);
    // At the default level (info) nothing is written
    const quiet = createLogger();
    quiet.time('x');
    quiet.timeEnd('x');
    expect(output.stdout()).toHaveLength(2);
  });

  it('Redaction', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    // README:begin
    const log = createLogger({
      redact: ['password', 'token', 'creditCard']
    });

    log.info({ user: 'john', password: 'secret123' });
    // {"user":"john","password":"[REDACTED]","level":30,"levelName":"info","time":...,"msg":""}
    // README:end
    expect(output.stdout().map(withoutTime)).toEqual([
      '{"user":"john","password":"[REDACTED]","level":30,"levelName":"info","time":...,"msg":""}',
    ]);
  });

  it('Redaction prose: depth, arrays, dotted paths, wildcards, case, no mutation', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    const log = createLogger({
      redact: ['password', 'user.token', 'headers.*', 'items[*].secret'],
    });
    const data = {
      deep: { list: [{ Password: 'a' }] },
      user: { token: 't', name: 'n' },
      other: { token: 'kept' },
      headers: { authorization: 'b', accept: 'c' },
      items: [{ secret: 's', id: 1 }],
    };
    const seen: unknown[] = [];
    log.on('log', (entry) => seen.push(entry));
    log.info(data);
    const entry = json(output.stdout()[0]!);
    expect(entry).toMatchObject({
      deep: { list: [{ Password: '[REDACTED]' }] },
      user: { token: '[REDACTED]', name: 'n' },
      other: { token: 'kept' },
      headers: { authorization: '[REDACTED]', accept: '[REDACTED]' },
      items: [{ secret: '[REDACTED]', id: 1 }],
    });
    expect(seen[0]).toMatchObject({ user: { token: '[REDACTED]' } });
    expect(data.user.token).toBe('t');
  });

  it('Multiple Transports', async () => {
    vi.stubEnv('NO_COLOR', '1'); // `colors: true` overrides it
    const output = captureOutput();
    const cwd = process.cwd();
    const dir = mkdtempSync(join(tmpdir(), 'oxog-log-readme-'));
    try {
      process.chdir(dir);
      // README:begin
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
      // README:end
      log.info({ port: 3000 }, 'Listening');
      await log.close();
      const [line] = output.stdout();
      expect(hasAnsi(line!)).toBe(true);
      expect(strip(line!)).toMatch(new RegExp(`^${TIME} INFO  Listening \\{"port":3000\\}$`));
      const file = readFileSync(join(dir, 'logs/app.log'), 'utf8');
      expect(file.split('\n').filter(Boolean).map(withoutTime)).toEqual([
        '{"port":3000,"level":30,"levelName":"info","time":...,"msg":"Listening"}',
      ]);
    } finally {
      process.chdir(cwd);
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each<ColorMode>(['NO_COLOR', 'FORCE_COLOR'])('Output Formats (%s)', (mode) => {
    colorMode(mode);
    const output = captureOutput();
    // README:begin
    // One JSON object per line
    const jsonLog = createLogger({ format: 'json' });

    // Human-readable line: [12:00:00] INFO  Listening {"port":3000}
    const prettyLog = createLogger({ format: 'pretty' });

    // Default: pretty when colors are on, JSON otherwise
    const autoLog = createLogger({ format: 'auto' });
    // README:end
    for (const log of [jsonLog, prettyLog, autoLog]) log.info({ port: 3000 }, 'Listening');
    const [jsonLine, prettyLine, autoLine] = output.stdout();
    const prettyText = new RegExp(`^${TIME} INFO  Listening \\{"port":3000\\}$`);

    expect(withoutTime(jsonLine!)).toBe(
      '{"port":3000,"level":30,"levelName":"info","time":...,"msg":"Listening"}'
    );
    expect(strip(prettyLine!)).toMatch(prettyText);
    if (mode === 'NO_COLOR') {
      expect(hasAnsi(prettyLine!)).toBe(false);
      expect(withoutTime(autoLine!)).toBe(withoutTime(jsonLine!));
    } else {
      expect(hasAnsi(prettyLine!)).toBe(true);
      expect(hasAnsi(autoLine!)).toBe(true);
      expect(strip(autoLine!)).toMatch(prettyText);
    }
    expect(hasAnsi(jsonLine!)).toBe(false);
  });

  it('Output Formats prose: FORCE_COLOR=0, colors option, timestamp: false', () => {
    const output = captureOutput();
    vi.stubEnv('NO_COLOR', undefined);
    vi.stubEnv('FORCE_COLOR', '0');
    createLogger().info('off');
    vi.stubEnv('FORCE_COLOR', 'false');
    createLogger().info('off too');
    createLogger({ colors: true, timestamp: false }).info('forced');
    vi.stubEnv('FORCE_COLOR', '1');
    createLogger({ colors: false }).info('plain');
    const [off, offToo, forced, plain] = output.stdout();
    expect(json(off!).msg).toBe('off');
    expect(json(offToo!).msg).toBe('off too');
    expect(hasAnsi(forced!)).toBe(true);
    expect(strip(forced!)).toBe('INFO  forced');
    expect(json(plain!).msg).toBe('plain');
  });

  it('Error Handling', async () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    const log = createLogger();
    const fetchData = (): Promise<unknown> =>
      Promise.reject(Object.assign(new Error('ECONNREFUSED'), { code: 'ECONNREFUSED' }));
    // README:begin
    try {
      const data = await fetchData();
    } catch (error) {
      // A caught value is `unknown` in strict TypeScript; ensureError() makes it an Error
      log.error(ensureError(error), 'Failed to fetch data');
    }

    log.fatal(new Error('Cannot start'), 'Server error');
    // README:end
    const [failed, fatal] = output.stderr().map(json);
    expect(failed).toMatchObject({
      levelName: 'error',
      msg: 'Failed to fetch data',
      err: { name: 'Error', message: 'ECONNREFUSED', code: 'ECONNREFUSED' },
    });
    expect(fatal).toMatchObject({
      levelName: 'fatal',
      msg: 'Server error',
      err: { name: 'Error', message: 'Cannot start', stack: expect.stringContaining('Cannot start') },
    });

    // A thrown string keeps both texts: the message and the error
    log.error(ensureError('socket hang up'), 'Failed to fetch data');
    expect(json(output.stderr()[2]!)).toMatchObject({
      msg: 'Failed to fetch data',
      err: { message: 'socket hang up' },
    });
  });

  it('Level Filtering', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    // README:begin
    const log = createLogger({ level: 'warn' });

    log.info('This will NOT appear');  // Below minimum level
    log.warn('This WILL appear');

    // Dynamic level change
    log.setLevel('debug');
    log.info('Now this appears');
    // README:end
    expect(output.stdout().map((line) => json(line).msg)).toEqual([
      'This WILL appear',
      'Now this appears',
    ]);
  });

  it('Source Location', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    // README:begin
    const log = createLogger({ source: true });

    log.info('Debug me');
    // {"level":30,"levelName":"info","time":...,"msg":"Debug me","file":"server.ts","line":42}
    // README:end
    const [line] = output.stdout();
    expect(withoutTime(line!)).toMatch(
      /^\{"level":30,"levelName":"info","time":\.\.\.,"msg":"Debug me","file":"readme-examples\.test\.ts","line":\d+\}$/
    );
  });

  it('Plugin System', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    // README:begin
    const log = createLogger({
      plugins: [
        redactPlugin(['apiKey', 'secret']),
        sourcePlugin()
      ]
    });
    // README:end
    expect(log.hasPlugin('redact')).toBe(true);
    expect(log.hasPlugin('source')).toBe(true);
    log.info({ apiKey: 'k', secret: 's', id: 1 }, 'call');
    expect(json(output.stdout()[0]!)).toMatchObject({
      apiKey: '[REDACTED]',
      secret: '[REDACTED]',
      id: 1,
      file: 'readme-examples.test.ts',
      line: expect.any(Number),
    });
  });

  it('Custom Plugin', () => {
    const log = createLogger({ transports: [{ name: 'none', write() {} }] });
    // README:begin
    const myPlugin: Plugin = {
      name: 'myPlugin',
      version: '1.0.0',
      install(kernel) {
        // Custom logic
      }
    };

    log.use(myPlugin);
    // README:end
    expect(log.hasPlugin('myPlugin')).toBe(true);
    expect(log.listPlugins().map((p) => p.name)).toContain('myPlugin');
  });

  it('Browser Usage', () => {
    // A browser: window.document exists. Colors are always on there.
    vi.stubGlobal('window', { document: {} });
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const output = captureOutput();
    // README:begin
    const log = createLogger();

    log.info('Hello from browser!');   // console.info with %c level style
    log.warn('Careful!');              // console.warn
    log.error('Something went wrong'); // console.error

    const child = log.child({ component: 'Auth' });
    child.info('Checking token');      // extra fields passed as an object
    // README:end
    const style = (color: string) => `color: ${color}; font-weight: bold;`;
    expect(info.mock.calls).toEqual([
      ['%c[INFO]', style('#2196f3'), 'Hello from browser!'],
      ['%c[INFO]', style('#2196f3'), 'Checking token', { component: 'Auth' }],
    ]);
    expect(warn.mock.calls).toEqual([['%c[WARN]', style('#ff9800'), 'Careful!']]);
    expect(error.mock.calls).toEqual([['%c[ERROR]', style('#f44336'), 'Something went wrong']]);
    expect([...output.stdout(), ...output.stderr()]).toEqual([]);
  });

  it('Transport Error Handling', async () => {
    const output = captureOutput();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing: Transport = {
      name: 'failing',
      write() {
        throw new Error('disk full');
      },
    };
    const log: Logger = createLogger({ transports: [failing] });
    // README:begin
    // Listen for transport failures
    log.on('error', ({ transport, error, entry }) => {
      console.error(`Transport ${transport} failed:`, error.message);
      // Optionally alert ops team or use fallback
    });
    // README:end
    log.info('lost');
    await log.flush();
    expect(consoleError.mock.calls).toEqual([['Transport failing failed:', 'disk full']]);
    expect(output.stderr()).toEqual(['[LOG TRANSPORT ERROR] failing: disk full']);
  });

  it('Sync vs Async Logging', () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    const before = process.listeners('uncaughtException');
    try {
      // README:begin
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
      // README:end
      const handler = process.listeners('uncaughtException').find((l) => !before.includes(l));
      expect(handler).toBeDefined();
      exit.mockImplementation(() => {
        // The fatal line is already written when process.exit() runs
        expect(output.stderr().map((line) => json(line).msg)).toEqual(['Uncaught exception']);
        return undefined as never;
      });
      handler!(new Error('boom'), 'uncaughtException');
      expect(exit).toHaveBeenCalledWith(1);
      expect(json(output.stderr()[0]!)).toMatchObject({
        levelName: 'fatal',
        err: { message: 'boom' },
      });
    } finally {
      for (const listener of process.listeners('uncaughtException')) {
        if (!before.includes(listener)) process.removeListener('uncaughtException', listener);
      }
    }
  });

  it('Buffering', async () => {
    colorMode('NO_COLOR');
    vi.useFakeTimers();
    const output = captureOutput();
    // README:begin
    const log = createLogger({ buffer: { size: 100, flushInterval: 1000 } });
    // README:end
    log.info('one');
    log.info('two');
    expect(output.stdout()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1000); // every second
    expect(output.stdout().map((line) => json(line).msg)).toEqual(['one', 'two']);

    for (let i = 0; i < 99; i++) log.info(`n${i}`);
    expect(output.stdout()).toHaveLength(2);
    log.info('n99'); // the 100th buffered entry
    expect(output.stdout()).toHaveLength(102);

    log.info('before error');
    log.error('error'); // buffered entries are written before it
    expect(output.stdout().at(-1)).toContain('"msg":"before error"');
    expect(output.stderr()).toHaveLength(1);

    log.info('at close');
    await log.close();
    expect(output.stdout().at(-1)).toContain('"msg":"at close"');
  });

  it('Efficient Redaction', () => {
    const largeObject = {
      user: 'john',
      password: 'secret123',
      session: { token: 't' },
      headers: { authorization: 'Bearer x', accept: 'application/json' },
    };
    // README:begin
    // More efficient than redactFields + JSON.stringify for large objects
    const json = stringifyWithRedaction(
      largeObject,
      ['password', 'token', 'headers.authorization']
    );
    // README:end
    expect(json).toBe(
      '{"user":"john","password":"[REDACTED]","session":{"token":"[REDACTED]"},"headers":{"authorization":"[REDACTED]","accept":"application/json"}}'
    );
  });

  it('Graceful Shutdown', async () => {
    colorMode('NO_COLOR');
    const output = captureOutput();
    const log = createLogger({ buffer: { size: 100, flushInterval: 0 } });
    log.info('buffered');
    expect(output.stdout()).toEqual([]);
    // README:begin
    // Write buffered entries and wait for pending writes
    await log.flush();

    // Cleanup and destroy (also flushes buffer)
    await log.close();
    // README:end
    expect(output.stdout().map((line) => json(line).msg)).toEqual(['buffered']);
    log.info('after close');
    expect(output.stdout()).toHaveLength(1);
  });
});

describe('README drift guard', () => {
  it('every README example is reproduced verbatim in this file', () => {
    const readme = readFileSync(readmePath, 'utf8');
    const source = readFileSync(thisFile, 'utf8');
    const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();
    const reproduced = [...source.matchAll(/\/\/ README:begin\n([\s\S]*?)\/\/ README:end/g)].map(
      (m) => normalize(m[1]!)
    );
    const blocks = [...readme.matchAll(/```(?:typescript|ts|tsx|js|javascript)\n([\s\S]*?)```/g)].map(
      (m) => m[1]!
    );
    for (const block of blocks) {
      const code = normalize(
        block
          .split('\n')
          .filter((line) => !line.startsWith('import '))
          .join('\n')
      );
      expect(reproduced, code.slice(0, 60)).toContain(code);
    }
    expect(blocks).toHaveLength(19);
  });
});

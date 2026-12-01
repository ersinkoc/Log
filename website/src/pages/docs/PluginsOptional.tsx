import { CodeBlock } from '../../components/code/CodeBlock';

export function PluginsOptional() {
  return (
    <div>
      <h1>Optional Plugins</h1>
      <p className="lead">
        Plugins exported for opt-in use, from <code>@oxog/log</code> and <code>@oxog/log/plugins</code>.
      </p>

      <p>
        Pass them in the <code>plugins</code> option or add them with <code>log.use()</code>. Several of them have a
        matching logger option (<code>redact</code>, <code>source</code>, <code>buffer</code>) that does the same thing
        without options of its own.
      </p>
      <CodeBlock
        code={`import { createLogger } from '@oxog/log';
import { redactPlugin, sourcePlugin, timingPlugin } from '@oxog/log/plugins';

const log = createLogger({
  plugins: [redactPlugin({ paths: ['password'] }), sourcePlugin(), timingPlugin()]
});

console.log(log.listPlugins().map((plugin) => plugin.name));
// [ 'level', 'format', 'timestamp', 'redact', 'source', 'timing' ]`}
        language="typescript"
      />

      <h2>Redact Plugin</h2>
      <p>
        <code>{"redactPlugin({ paths, placeholder })"}</code> masks fields in every entry, in addition to the logger's{' '}
        <code>redact</code> option. <code>{"redactPlugin(['apiKey'])"}</code> is a shorthand for{' '}
        <code>{"{ paths: ['apiKey'] }"}</code>. Path rules are described under{' '}
        <a href="/docs/structured">Structured Logging</a>.
      </p>
      <CodeBlock
        code={`import { createLogger, redactPlugin } from '@oxog/log';

const log = createLogger({
  colors: false,
  plugins: [redactPlugin({ paths: ['password'], placeholder: '***' })]
});

log.info({ user: 'john', password: 'secret' }, 'Login');
// {"user":"john","password":"***","level":30,"levelName":"info","time":...,"msg":"Login"}`}
        language="typescript"
      />

      <h2>Source Plugin</h2>
      <p>
        <code>{"sourcePlugin({ depth, includeColumn, includeFullPath })"}</code> adds the caller's <code>file</code> and{' '}
        <code>line</code> (and <code>column</code>) to every entry, like the <code>source: true</code> option.{' '}
        <code>depth</code> skips that many extra frames, for loggers wrapped in your own helper. Locations come from V8
        stack traces (Node.js, Chromium); elsewhere no fields are added.
      </p>
      <CodeBlock
        code={`const log = createLogger({ colors: false, plugins: [sourcePlugin({ includeColumn: true })] });

log.info('Here');
// {"level":30,"levelName":"info","time":...,"msg":"Here","file":"server.ts","line":12,"column":5}`}
        language="typescript"
      />

      <h2>Timing Plugin</h2>
      <p>
        Not needed: timing is built into every logger. The timing methods log at <code>debug</code> level with{' '}
        <code>label</code> and <code>duration</code> (milliseconds) fields:
      </p>
      <CodeBlock
        code={`const log = createLogger({ level: 'debug', colors: false });

log.time('db-query');
await database.query('SELECT * FROM users');
log.timeEnd('db-query');
// {"label":"db-query","duration":45.23,"level":20,"levelName":"debug","time":...,"msg":"db-query: 45.23ms"}

const users = await log.timeAsync('load-users', () => database.query('SELECT * FROM users'));`}
        language="typescript"
      />

      <h2>Correlation Plugin</h2>
      <p>
        <code>log.withCorrelation(id?)</code> is built in (see <a href="/docs/child-loggers">Child Loggers</a>). Without an
        ID it generates a UUID, or, when <code>{"correlationPlugin({ prefix, generator })"}</code> is installed on that
        logger, an ID from the plugin's <code>generator</code> or <code>prefix</code>:
      </p>
      <CodeBlock
        code={`import { createLogger, correlationPlugin } from '@oxog/log';

const log = createLogger({ colors: false, plugins: [correlationPlugin({ prefix: 'req' })] });

log.withCorrelation().info('Request received');
// {...,"msg":"Request received","correlationId":"req_mx4j9xsbbme7hljm"}`}
        language="typescript"
      />

      <h2>Buffer Plugin</h2>
      <p>
        <code>{"bufferPlugin({ size, flushInterval })"}</code> (also installed by the <code>buffer</code> logger option) holds
        non-sync entries and writes them in order when <code>size</code> entries are buffered (default 100), every{' '}
        <code>flushInterval</code> ms (default 1000, <code>0</code> disables the timer), before any error/fatal entry, on{' '}
        <code>flush()</code> / <code>close()</code>, and at process exit. Child loggers share their parent's buffer. The
        timer does not keep the process alive.
      </p>
      <CodeBlock
        code={`const log = createLogger({ buffer: { size: 50, flushInterval: 500 } });

log.info('queued');
log.error('written now, after "queued"');
await log.flush();`}
        language="typescript"
      />

      <h2>Browser Plugin</h2>
      <p>
        <code>{"browserPlugin({ grouping, styled, styles })"}</code> is deprecated: it only stores its options and has no
        effect on output. Browser output comes from the console transport, which already uses the matching{' '}
        <code>console</code> method and <code>%c</code> styles.
      </p>
    </div>
  );
}

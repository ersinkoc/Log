import { CodeBlock } from '../../components/code/CodeBlock';

export function PluginsOptional() {
  return (
    <div>
      <h1>Optional Plugins</h1>
      <p className="lead">
        Plugins exported for opt-in use, from <code>@oxog/log</code> and <code>@oxog/log/plugins</code>.
      </p>

      <p>
        <strong>Status in 1.1.0:</strong> these plugins install and show up in <code>listPlugins()</code>, but the logger does
        not call the functions they register. None of them changes what gets written. Where the same feature is built into the
        logger, or an exported helper does the job, it is shown below.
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
        <code>{"redactPlugin({ paths, placeholder })"}</code> is meant to mask fields, but entries are not redacted in 1.1.0.
        Redact objects before logging them with <code>redactFields()</code>:
      </p>
      <CodeBlock
        code={`import { createLogger, redactFields } from '@oxog/log';

const log = createLogger({ colors: false });

log.info(redactFields({ user: 'john', password: 'secret' }, ['password']), 'Login');
// {"user":"john","password":"[REDACTED]","level":30,"levelName":"info","time":...,"msg":"Login"}`}
        language="typescript"
      />

      <h2>Source Plugin</h2>
      <p>
        <code>{"sourcePlugin({ depth })"}</code> is meant to add the caller's file and line. In 1.1.0 entries do not get{' '}
        <code>file</code>/<code>line</code> fields.
      </p>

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
        Not needed: <code>log.withCorrelation(id?)</code> is built in (see <a href="/docs/child-loggers">Child Loggers</a>).
        The plugin's <code>prefix</code> and <code>generator</code> options are not used by <code>withCorrelation()</code>,
        which generates a UUID when no ID is passed.
      </p>

      <h2>Buffer Plugin</h2>
      <p>
        <code>{"bufferPlugin({ size, flushInterval })"}</code> (and the <code>buffer</code> logger option) are meant to batch
        entries. In 1.1.0 entries are still written immediately. For batched delivery over the network use{' '}
        <code>httpTransport</code>, which batches by itself.
      </p>

      <h2>Browser Plugin</h2>
      <p>
        <code>{"browserPlugin({ grouping, styled, styles })"}</code> only stores its options in 1.1.0. Browser output comes
        from the console transport, which already uses the matching <code>console</code> method and <code>%c</code> styles.
      </p>
    </div>
  );
}

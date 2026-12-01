import { CodeBlock } from '../../components/code/CodeBlock';

export function PluginsCore() {
  return (
    <div>
      <h1>Core Plugins</h1>
      <p className="lead">
        Plugins that are installed on every logger.
      </p>

      <p>
        <code>createLogger()</code> installs <code>levelPlugin</code>, <code>formatPlugin</code> and{' '}
        <code>timestampPlugin</code> before any plugins you pass. They keep their settings in the logger context.
        The level check, the entry timestamp and the console output are built into the logger and its transports, so
        you configure them through logger and transport options, not through these plugins.
      </p>
      <CodeBlock
        code={`import { createLogger } from '@oxog/log';

const log = createLogger();

console.log(log.listPlugins().map((plugin) => plugin.name));
// [ 'level', 'format', 'timestamp' ]`}
        language="typescript"
      />

      <h2>Level Plugin</h2>
      <p>
        Stores the minimum level. Set it with the <code>level</code> option or <code>log.setLevel()</code>; see{' '}
        <a href="/docs/levels">Log Levels</a>.
      </p>

      <h2>Format Plugin</h2>
      <p>
        Stores the resolved <code>format</code> option in the context. The default console transport writes{' '}
        <code>'json'</code> as one JSON object per line and <code>'pretty'</code> as a readable line (colored when{' '}
        <code>colors</code> is on). The default <code>'auto'</code> picks pretty when colors are on (a TTY without{' '}
        <code>NO_COLOR</code>, or <code>FORCE_COLOR</code>) and JSON otherwise.
      </p>
      <CodeBlock
        code={`const log = createLogger({ format: 'json' });

log.info('Hello');
// {"level":30,"levelName":"info","time":1764590400000,"msg":"Hello"}

createLogger({ format: 'pretty', colors: false }).info('Hello');
// [12:00:00] INFO  Hello`}
        language="typescript"
      />

      <h2>Timestamp Plugin</h2>
      <p>
        Every entry gets <code>time</code> (milliseconds since the epoch). <code>timestamp: false</code> hides it in the
        default console output (no <code>[HH:MM:SS]</code> prefix, no <code>time</code> in JSON lines); entries passed to
        transports and events still carry it.
      </p>

      <h2>Core Plugin Behavior</h2>
      <p>Core plugins are:</p>
      <ul>
        <li>Installed automatically when creating a logger, before the plugins you pass</li>
        <li>Listed by <code>listPlugins()</code></li>
        <li>Removable with <code>unregister()</code>, which does not stop logging</li>
      </ul>
    </div>
  );
}

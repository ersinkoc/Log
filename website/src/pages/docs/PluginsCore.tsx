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
        Resolves the <code>format</code> option (<code>'json' | 'pretty' | 'auto'</code>) into the context. In 1.1.0 the
        console transport does not read it: its output is chosen by <code>colors</code> (colored line when{' '}
        <code>true</code>, JSON line when <code>false</code>).
      </p>
      <CodeBlock
        code={`const log = createLogger({ colors: false });

log.info('Hello');
// {"level":30,"levelName":"info","time":1764590400000,"msg":"Hello"}`}
        language="typescript"
      />

      <h2>Timestamp Plugin</h2>
      <p>
        Every entry gets <code>time</code> (milliseconds since the epoch). The logger's <code>timestamp</code> option does not
        remove it in 1.1.0; to hide the time in colored console output use <code>{"consoleTransport({ timestamp: false })"}</code>.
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

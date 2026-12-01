import { CodeBlock } from '../../components/code/CodeBlock';

export function PluginsCustom() {
  return (
    <div>
      <h1>Custom Plugins</h1>
      <p className="lead">
        Build your own plugins to extend @oxog/log functionality.
      </p>

      <h2>Plugin Structure</h2>
      <p>
        The <code>Plugin</code> type comes from <code>@oxog/types</code> (install it with{' '}
        <code>npm install -D @oxog/types</code> if your package manager does not hoist it). Use{' '}
        <code>{'Plugin<LogContext>'}</code> to get a typed logger context:
      </p>
      <CodeBlock
        code={`import type { Plugin } from '@oxog/types';
import type { LogContext } from '@oxog/log';

const myPlugin: Plugin<LogContext> = {
  name: 'my-plugin',
  version: '1.0.0',
  install(kernel) {
    // Runs when the plugin is registered
    const ctx = kernel.getContext();
  },
  onDestroy() {
    // Runs when the logger is closed
  }
};`}
        language="typescript"
      />

      <h2>Enrichment Plugin</h2>
      <p>Add fields to every log entry through the context bindings:</p>
      <CodeBlock
        code={`import os from 'node:os';

const environmentPlugin: Plugin<LogContext> = {
  name: 'environment',
  version: '1.0.0',
  install(kernel) {
    const { bindings } = kernel.getContext();
    bindings.env = process.env.NODE_ENV;
    bindings.hostname = os.hostname();
  }
};

const log = createLogger({ plugins: [environmentPlugin] });
log.info('Started');
// [12:00:00] INFO  Started {"env":"production","hostname":"web-1"}`}
        language="typescript"
      />

      <h2>Transform Plugin</h2>
      <p>
        Subscribe to the logger's emitter. <code>'log'</code> handlers run before the entry is handed to the transports,
        so changes to the entry show up in the output:
      </p>
      <CodeBlock
        code={`const uppercasePlugin: Plugin<LogContext> = {
  name: 'uppercase',
  version: '1.0.0',
  install(kernel) {
    kernel.getContext().emitter.on('log', (entry) => {
      entry.msg = entry.msg.toUpperCase();
    });
  }
};

const log = createLogger({ colors: false });
log.use(uppercasePlugin);
log.info('hello world');
// {"level":30,"levelName":"info","time":...,"msg":"HELLO WORLD"}`}
        language="typescript"
      />

      <h2>Filtering</h2>
      <p>
        A plugin cannot drop entries: every entry that passes the level check is written. To filter, use the logger
        level or a custom transport (see <a href="/docs/transports">Transports</a>).
      </p>

      <h2>Best Practices</h2>
      <ul>
        <li>Always provide <code>name</code> and <code>version</code></li>
        <li>Implement <code>onDestroy</code> for cleanup</li>
        <li>Keep plugins focused on a single responsibility</li>
        <li>Handle errors gracefully to avoid breaking the logger</li>
        <li>Pass plugins in the <code>plugins</code> option if child loggers should get them too</li>
      </ul>
    </div>
  );
}

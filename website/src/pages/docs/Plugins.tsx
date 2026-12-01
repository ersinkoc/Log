import { CodeBlock } from '../../components/code/CodeBlock';

export function Plugins() {
  return (
    <div>
      <h1>Plugin System</h1>
      <p className="lead">
        Extend @oxog/log with the micro-kernel plugin architecture from @oxog/plugin.
      </p>

      <h2>What are Plugins?</h2>
      <p>
        Every logger owns an @oxog/plugin kernel. A plugin is an object with a <code>name</code>, a <code>version</code> and
        an <code>install(kernel)</code> hook. Through <code>kernel.getContext()</code> a plugin reaches the logger's shared
        context: the bindings added to every entry, the event emitter that sees every entry, the level and the transports.
      </p>

      <h2>Plugin Categories</h2>
      <table>
        <thead>
          <tr>
            <th>Category</th>
            <th>Plugins</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Core</td>
            <td>Level, Format, Timestamp</td>
            <td>Installed on every logger</td>
          </tr>
          <tr>
            <td>Optional</td>
            <td>Redact, Source, Timing, Correlation, Buffer, Browser</td>
            <td>Exported for opt-in use; see <a href="/docs/plugins/optional">their current status</a></td>
          </tr>
        </tbody>
      </table>

      <h2>Using Plugins</h2>
      <CodeBlock
        code={`import { createLogger } from '@oxog/log';
import type { Plugin } from '@oxog/types';
import type { LogContext } from '@oxog/log';

// Adds "service":"api" to every entry
const servicePlugin: Plugin<LogContext> = {
  name: 'service',
  version: '1.0.0',
  install(kernel) {
    kernel.getContext().bindings.service = 'api';
  }
};

const log = createLogger({ plugins: [servicePlugin] });`}
        language="typescript"
      />

      <h2>Plugin Management</h2>
      <CodeBlock
        code={`// Register plugin at runtime (returns the logger)
log.use(myPlugin);

// Check if plugin exists
if (log.hasPlugin('service')) {
  console.log('Service plugin installed');
}

// List all plugins (plugin objects)
const names = log.listPlugins().map((plugin) => plugin.name);
// ['level', 'format', 'timestamp', 'service', ...]

// Unregister plugin (returns true if it was registered)
log.unregister('service');`}
        language="typescript"
      />

      <h2>Observing Entries</h2>
      <p>
        There are no <code>beforeLog</code>/<code>afterLog</code> hooks. To see entries, subscribe to the logger's events
        with <code>log.on('log', handler)</code> (or <code>'log:info'</code>, <code>'log:error'</code>, ...), or inside a
        plugin with <code>kernel.on('log', handler)</code>. Handlers run before the entry is handed to the transports and
        receive it already redacted. Entries cannot be dropped by a plugin.
      </p>

      <h2>Next Steps</h2>
      <ul>
        <li><a href="/docs/plugins/core">Core Plugins</a> - Installed on every logger</li>
        <li><a href="/docs/plugins/optional">Optional Plugins</a> - Redaction, source location, correlation IDs, buffering</li>
        <li><a href="/docs/plugins/custom">Custom Plugins</a> - Build your own</li>
      </ul>
    </div>
  );
}

import { CodeBlock } from '../../components/code/CodeBlock';

export function QuickStart() {
  return (
    <div>
      <h1>Quick Start</h1>
      <p className="lead">
        Get up and running with @oxog/log in minutes.
      </p>

      <h2>Create a Logger</h2>
      <CodeBlock
        code={`import { createLogger } from '@oxog/log';

const log = createLogger();`}
        language="typescript"
      />

      <p>
        With no transports configured, the logger writes to the console. In a color terminal each entry is one colored line
        (<code>[HH:MM:SS] LEVEL message {"{extra fields}"}</code>); when output is piped, or <code>NO_COLOR</code> is set, it is one
        JSON object per line. <code>FORCE_COLOR</code>, <code>colors</code> and <code>format</code> override the default.
        <code>error</code> and <code>fatal</code> go to stderr, everything else to stdout.
      </p>

      <h2>Basic Logging</h2>
      <CodeBlock
        code={`// Simple messages
log.info('Server started');
log.warn('Deprecated API usage');
log.error('Connection failed');

// With metadata
log.info({ port: 3000 }, 'Listening on port');
log.error({ code: 'ECONNREFUSED' }, 'Database error');

// [12:00:00] INFO  Listening on port {"port":3000}
// [12:00:00] ERROR Database error {"code":"ECONNREFUSED"}`}
        language="typescript"
      />

      <h2>Log Levels</h2>
      <p>Six log levels are available, from most to least verbose. The default minimum level is <code>info</code>:</p>
      <CodeBlock
        code={`log.trace('Detailed debugging');   // Level 10
log.debug('Debug information');    // Level 20
log.info('Informational');         // Level 30
log.warn('Warning');               // Level 40
log.error('Error occurred');       // Level 50
log.fatal('Fatal error');          // Level 60`}
        language="typescript"
      />

      <h2>Child Loggers</h2>
      <p>Create scoped loggers with inherited context:</p>
      <CodeBlock
        code={`const dbLog = log.child({ module: 'database' });
dbLog.info('Connected');
// [12:00:00] INFO  Connected {"module":"database"}

const queryLog = dbLog.child({ operation: 'select' });
queryLog.info('Executing query');
// [12:00:00] INFO  Executing query {"module":"database","operation":"select"}`}
        language="typescript"
      />

      <h2>Error Handling</h2>
      <CodeBlock
        code={`try {
  await database.connect();
} catch (error) {
  log.error(error as Error, 'Failed to connect');
  // Adds err: { name, message, stack } to the entry
}`}
        language="typescript"
      />

      <h2>Configuration Options</h2>
      <CodeBlock
        code={`const log = createLogger({
  level: 'debug',                 // Minimum log level (default 'info')
  name: 'api',                    // Added to every entry as "name"
  format: 'json',                 // 'json' | 'pretty' | 'auto' (default)
  redact: ['password', 'user.token'], // Masked in every entry
  context: { service: 'api' },    // Fields added to every entry
  sync: { error: true, fatal: true }, // Levels written synchronously (default)
});`}
        language="typescript"
      />
      <p>
        See the <a href="/api">API reference</a> for every option.
      </p>

      <h2>Next Steps</h2>
      <ul>
        <li>Learn about <a href="/docs/levels">Log Levels</a></li>
        <li>Explore <a href="/docs/structured">Structured Logging</a></li>
        <li>Configure <a href="/docs/transports">Transports</a></li>
        <li>Extend with <a href="/docs/plugins">Plugins</a></li>
      </ul>
    </div>
  );
}

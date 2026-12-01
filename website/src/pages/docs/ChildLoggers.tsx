import { CodeBlock } from '../../components/code/CodeBlock';

export function ChildLoggers() {
  return (
    <div>
      <h1>Child Loggers</h1>
      <p className="lead">
        Create scoped loggers with inherited context for organized logging.
      </p>

      <h2>Creating Child Loggers</h2>
      <CodeBlock
        code={`import { createLogger } from '@oxog/log';

const log = createLogger({ colors: false });

// Create a child logger with additional context
const dbLog = log.child({ module: 'database' });

dbLog.info('Connected');
// {"module":"database","level":30,"levelName":"info","time":1764590400000,"msg":"Connected"}`}
        language="typescript"
      />

      <h2>Nested Children</h2>
      <CodeBlock
        code={`const log = createLogger({ level: 'debug', colors: false });

const dbLog = log.child({ module: 'database' });
const queryLog = dbLog.child({ operation: 'query' });
const insertLog = dbLog.child({ operation: 'insert' });

queryLog.debug('SELECT * FROM users');
// {"module":"database","operation":"query","level":20,"levelName":"debug","time":...,"msg":"SELECT * FROM users"}

insertLog.debug('INSERT INTO users...');
// {"module":"database","operation":"insert","level":20,"levelName":"debug","time":...,"msg":"INSERT INTO users..."}`}
        language="typescript"
      />

      <h2>Request Scoping</h2>
      <CodeBlock
        code={`import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createLogger } from '@oxog/log';

const log = createLogger();

createServer((req, res) => {
  // Request-scoped logger: every entry carries these fields
  const reqLog = log.child({
    requestId: req.headers['x-request-id'] ?? randomUUID(),
    method: req.method,
    path: req.url
  });

  reqLog.info('Request received');
  res.end('ok');
}).listen(3000);`}
        language="typescript"
      />

      <h2>Correlation IDs</h2>
      <p>
        Use <code>withCorrelation</code> for request tracking. Pass an ID, or call it without arguments to generate a random UUID:
      </p>
      <CodeBlock
        code={`const reqLog = log.withCorrelation('req-abc-123');

reqLog.info('Request received');
reqLog.info('Processing');
reqLog.info('Response sent');
// Every entry gets "correlationId":"req-abc-123"
// (visible in JSON output; the colored console line omits it)

const autoLog = log.withCorrelation(); // random UUID`}
        language="typescript"
      />

      <h2>Component Loggers</h2>
      <CodeBlock
        code={`// In different modules
// auth.ts
export const authLog = log.child({ component: 'auth' });

// payments.ts
export const paymentLog = log.child({ component: 'payments' });

// Usage
authLog.info('User authenticated');
paymentLog.info({ amount: 99.99 }, 'Payment processed');`}
        language="typescript"
      />

      <h2>Context Inheritance</h2>
      <p>A child is created from its parent's options and shares:</p>
      <ul>
        <li>The current log level (a copy: changing the parent's level later does not change the child)</li>
        <li>The same transport instances</li>
        <li>The <code>colors</code> and other options passed to <code>createLogger</code></li>
        <li>
          Plugins passed in the <code>plugins</code> option (installed again on the child; plugins added later
          with <code>use()</code> are not)
        </li>
        <li>The parent's buffer (with the <code>buffer</code> option), so parent and child lines stay in order</li>
        <li>The parent's bindings, merged with the child's</li>
      </ul>
    </div>
  );
}

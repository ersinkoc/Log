import { CodeBlock } from '../../components/code/CodeBlock';

export function Structured() {
  return (
    <div>
      <h1>Structured Logging</h1>
      <p className="lead">
        Attach metadata objects to log entries for better searchability and analysis.
      </p>

      <h2>Basic Usage</h2>
      <p>
        Pass an object as the first argument, message as the second. The examples on this page use{' '}
        <code>colors: false</code>, which makes the console transport print one JSON object per line:
      </p>
      <CodeBlock
        code={`import { createLogger } from '@oxog/log';

const log = createLogger({ colors: false });

log.info({ userId: 123, action: 'login' }, 'User logged in');
// {"userId":123,"action":"login","level":30,"levelName":"info","time":1764590400000,"msg":"User logged in"}`}
        language="typescript"
      />

      <h2>Automatic Error Serialization</h2>
      <CodeBlock
        code={`try {
  await fetchData();
} catch (error) {
  log.error(error as Error, 'Failed to fetch data');
  // Adds err: { name, message, stack }
  // Without a message argument, msg is the error's message
}`}
        language="typescript"
      />

      <h2>Nested Objects</h2>
      <CodeBlock
        code={`log.info({
  request: {
    method: 'POST',
    path: '/api/users',
    headers: { 'content-type': 'application/json' }
  },
  response: {
    status: 201,
    duration: 45
  }
}, 'API request completed');`}
        language="typescript"
      />

      <h2>Merging with Child Context</h2>
      <CodeBlock
        code={`const reqLog = log.child({ requestId: 'abc-123' });

reqLog.info({ userId: 456 }, 'Processing request');
// {"requestId":"abc-123","userId":456,"level":30,"levelName":"info","time":1764590400000,"msg":"Processing request"}`}
        language="typescript"
      />

      <h2>Redacting Sensitive Data</h2>
      <p>
        The <code>redact</code> logger option and <code>redactPlugin()</code> are accepted, but in 1.1.0 they are not applied
        to log entries: fields are written unchanged. Until that is fixed, redact objects yourself with the exported{' '}
        <code>redactFields()</code> (or <code>createRedactor()</code>) before logging them:
      </p>
      <CodeBlock
        code={`import { createLogger, redactFields } from '@oxog/log';

const log = createLogger({ colors: false });

const attempt = { user: 'john', password: 'secret123' };
log.info(redactFields(attempt, ['password']), 'Login attempt');
// {"user":"john","password":"[REDACTED]","level":30,"levelName":"info","time":1764590400000,"msg":"Login attempt"}`}
        language="typescript"
      />

      <h2>Best Practices</h2>
      <ul>
        <li>Use consistent field names across your application</li>
        <li>Keep objects relatively flat for easier querying</li>
        <li>Always redact sensitive information</li>
        <li>Use child loggers to avoid repetitive context</li>
      </ul>
    </div>
  );
}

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
        <code>colors: false</code>, which (with the default <code>format: 'auto'</code>) makes the console transport print
        one JSON object per line:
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
        The <code>redact</code> option masks fields in every entry before <code>log</code> events and any transport see it.
        Your objects are not modified.
      </p>
      <CodeBlock
        code={`import { createLogger } from '@oxog/log';

const log = createLogger({
  colors: false,
  redact: ['password', 'user.token', 'cards[*].number']
});

log.info({
  password: 'secret123',
  user: { name: 'john', token: 'abc' },
  cards: [{ number: '4111111111111111', brand: 'visa' }]
}, 'Login attempt');
// {"password":"[REDACTED]","user":{"name":"john","token":"[REDACTED]"},
//  "cards":[{"number":"[REDACTED]","brand":"visa"}],"level":30,"levelName":"info","time":...,"msg":"Login attempt"}`}
        language="typescript"
      />
      <ul>
        <li>A bare name (<code>'password'</code>) matches that key at any depth, inside nested objects and arrays</li>
        <li>
          A dotted path (<code>'user.token'</code>) starts at the entry root; arrays on the way are looked through, so{' '}
          <code>'cards.number'</code> also covers every card
        </li>
        <li>
          <code>*</code> matches any key or index (<code>'headers.*'</code>), <code>[*]</code> any index, and a number one
          index (<code>'cards.0.number'</code>)
        </li>
        <li>Keys are compared case-insensitively; <code>level</code>, <code>levelName</code>, <code>time</code> and <code>msg</code> of the entry itself are never masked</li>
      </ul>
      <p>
        To redact an object outside of logging, use the exported <code>redactFields()</code> or{' '}
        <code>stringifyWithRedaction()</code>.
      </p>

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

import { CodeBlock } from '../../components/code/CodeBlock';

export function Transports() {
  return (
    <div>
      <h1>Transports</h1>
      <p className="lead">
        Configure where your logs are sent with multiple transport options.
      </p>

      <h2>Available Transports</h2>
      <table>
        <thead>
          <tr>
            <th>Transport</th>
            <th>Environment</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><code>consoleTransport</code></td>
            <td>Node.js, Browser</td>
            <td>Colored lines or JSON lines on stdout/stderr; browser console in browsers</td>
          </tr>
          <tr>
            <td><code>fileTransport</code></td>
            <td>Node.js</td>
            <td>JSON lines in a file, with time/size rotation and optional gzip</td>
          </tr>
          <tr>
            <td><code>streamTransport</code></td>
            <td>Node.js</td>
            <td>JSON lines to any writable stream</td>
          </tr>
          <tr>
            <td><code>httpTransport</code></td>
            <td>Node.js, Browser</td>
            <td>Batches entries and POSTs them as a JSON array (uses <code>fetch</code>)</td>
          </tr>
          <tr>
            <td><code>localStorageTransport</code></td>
            <td>Browser</td>
            <td>Persist logs to localStorage</td>
          </tr>
        </tbody>
      </table>
      <p>
        When <code>transports</code> is empty or omitted, the logger uses <code>{"consoleTransport({ colors, format, timestamp })"}</code>{' '}
        with the logger's options. Transports that do not support the current runtime are skipped. The console and file
        transports keep lines in call order, also when synchronous error/fatal writes mix with asynchronous ones.
      </p>

      <h2>Console Transport</h2>
      <CodeBlock
        code={`import { createLogger, consoleTransport } from '@oxog/log';

const log = createLogger({
  transports: [
    consoleTransport({
      format: 'pretty', // 'json' | 'pretty' | 'auto' (pretty when colors are on)
      colors: true,     // ANSI colors in pretty output
      timestamp: true,  // false: no [HH:MM:SS] prefix / no "time" in JSON lines
      levelColors: { info: 'green' }
    })
  ]
});`}
        language="typescript"
      />
      <p>
        Without <code>colors</code>, colors are on when stdout is a TTY and <code>NO_COLOR</code> is not set;{' '}
        <code>FORCE_COLOR</code> overrides that (<code>0</code>/<code>false</code> disables). Without <code>format</code>, output
        is a pretty line when colors are on and a JSON line otherwise.
      </p>

      <h2>File Transport</h2>
      <CodeBlock
        code={`import { createLogger, fileTransport } from '@oxog/log';

const log = createLogger({
  transports: [
    fileTransport({
      path: './logs/app.log',
      rotate: '1d',       // Rotate daily (s, m, h, d, w)
      maxSize: '10MB',    // ...or when the file reaches 10 MB
      maxFiles: 7,        // Keep 7 rotated files (default 5)
      compress: true      // Gzip rotated files
    })
  ]
});`}
        language="typescript"
      />

      <h2>HTTP Transport</h2>
      <CodeBlock
        code={`import { createLogger, httpTransport } from '@oxog/log';

const log = createLogger({
  transports: [
    httpTransport({
      url: 'https://logs.example.com/ingest',
      method: 'POST',
      headers: {
        'Authorization': 'Bearer token123'
      },
      batch: 100,      // Send when 100 entries are queued (default 100)
      interval: 5000,  // ...or every 5 seconds (default 5000)
      retry: 3         // Retries with exponential backoff (default 3)
    })
  ]
});`}
        language="typescript"
      />

      <h2>Multiple Transports</h2>
      <CodeBlock
        code={`const log = createLogger({
  transports: [
    consoleTransport({ colors: true }),
    fileTransport({ path: './logs/app.log' }),
    httpTransport({ url: 'https://logs.example.com' })
  ]
});

// Logs are sent to all transports`}
        language="typescript"
      />

      <h2>Per-Transport Filtering</h2>
      <p>
        Transports have no <code>level</code> option: every transport receives every entry that passes the logger's level.
        To send only some entries to a destination, write a small transport of your own:
      </p>
      <CodeBlock
        code={`import { createLogger, consoleTransport, LogLevel } from '@oxog/log';
import type { Transport } from '@oxog/log';

const errorsToStderr: Transport = {
  name: 'errors-to-stderr',
  write(entry) {
    if (entry.level >= LogLevel.Error) {
      process.stderr.write(JSON.stringify(entry) + '\\n');
    }
  }
};

const log = createLogger({
  level: 'debug',
  transports: [consoleTransport({ colors: true }), errorsToStderr]
});`}
        language="typescript"
      />
    </div>
  );
}

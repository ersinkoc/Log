// Runs against the installed package (scripts/check-package.mjs): the shared
// @oxog code (@oxog/plugin, @oxog/emitter, @oxog/pigment, @oxog/types) is
// bundled, so nothing else is installed or imported.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Writable } from 'node:stream';

const require = createRequire(import.meta.url);
const manifestPath = require.resolve('@oxog/log/package.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
assert.deepEqual(Object.keys(manifest.dependencies ?? {}), [], 'no runtime dependencies');
for (const name of ['@oxog/emitter', '@oxog/pigment', '@oxog/plugin', '@oxog/types']) {
  assert.throws(
    () => require.resolve(name),
    { code: 'MODULE_NOT_FOUND' },
    `${name} must not be installed`
  );
}

const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(c?js|d\.c?ts)$/.test(name)) files.push(path);
  }
};
walk(join(dirname(manifestPath), 'dist'));
for (const file of files) {
  // Code only: JSDoc examples mention '@oxog/log' itself
  const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(
    code,
    /from\s*['"]@oxog\/|require\(['"]@oxog\/|import\(['"]@oxog\//,
    `${file} imports an @oxog package`
  );
}

for (const [mode, log] of [
  ['ESM', await import('@oxog/log')],
  ['CommonJS', require('@oxog/log')],
]) {
  const chunks = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      chunks.push(chunk.toString());
      done();
    },
  });
  const logger = log.createLogger({
    format: 'json',
    timestamp: false,
    transports: [log.streamTransport({ stream })],
  });
  // Bundled emitter delivers log events; plugins get the bundled pigment in their context
  const events = [];
  let styled = '';
  logger.on('log', (entry) => events.push(entry.msg));
  logger.use({
    name: 'probe',
    version: '1.0.0',
    install(kernel) {
      styled = kernel.getContext().pigment.red.bold('probe');
    },
  });
  logger.info('hello');
  await logger.flush();
  assert.deepEqual(events, ['hello'], `${mode}: log event`);
  assert.equal(JSON.parse(chunks.join('')).msg, 'hello', `${mode}: JSON record`);
  assert.ok(styled.includes('probe'), `${mode}: pigment styles text`);
  // Bundled kernel rejects a duplicate plugin with its PluginError
  assert.throws(
    () => logger.use({ name: 'level', version: '1.0.0', install() {} }),
    (error) => error.name === 'PluginError' && error.code === 'PLUGIN_ERROR',
    `${mode}: duplicate plugin`
  );
  await logger.close();
}
console.log(`No @oxog dependencies (${files.length} files checked)`);

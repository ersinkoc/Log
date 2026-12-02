import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Writable } from 'node:stream';
import { test } from 'node:test';

const require = createRequire(import.meta.url);

for (const [mode, load] of [
  ['ESM', (entry) => import(entry)],
  ['CommonJS', async (entry) => require(entry)],
]) {
  test(`${mode} emits JSON records through the public stream transport`, async () => {
    const { createLogger } = await load('@oxog/log');
    const { redactPlugin } = await load('@oxog/log/plugins');
    const { streamTransport } = await load('@oxog/log/transports');
    assert.equal(redactPlugin().name, 'redact');

    const chunks = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        chunks.push(chunk.toString());
        done();
      },
    });
    const logger = createLogger({
      level: 'info',
      format: 'json',
      colors: false,
      transports: [streamTransport({ stream })],
    }).child({ tenantId: 'tenant-fixture', requestId: 'req-fixture' });
    assert.equal(logger.hasPlugin('level'), true);
    assert.ok(logger.listPlugins().some((plugin) => plugin.name === 'level'));
    logger.debug('filtered');
    logger.info({ pluginId: 'example-hello' }, 'package fixture');
    await logger.close();

    const lines = chunks.join('').trim().split('\n');
    assert.equal(lines.length, 1);
    const { levelName, msg, pluginId, tenantId, requestId } = JSON.parse(lines[0]);
    assert.deepEqual(
      { levelName, msg, pluginId, tenantId, requestId },
      {
        levelName: 'info',
        msg: 'package fixture',
        pluginId: 'example-hello',
        tenantId: 'tenant-fixture',
        requestId: 'req-fixture',
      }
    );
  });
}

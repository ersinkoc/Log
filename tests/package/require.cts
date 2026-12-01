import streams = require('node:stream');
import core = require('@oxog/log');
import plugins = require('@oxog/log/plugins');
import transports = require('@oxog/log/transports');

const logger: core.Logger = core.createLogger({
  transports: [transports.streamTransport({ stream: new streams.Writable() })],
});
const plugin = plugins.redactPlugin();
export = { logger, plugin };

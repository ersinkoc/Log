import { Writable } from 'node:stream';
import { createLogger, type Logger } from '@oxog/log';
import { redactPlugin } from '@oxog/log/plugins';
import { streamTransport } from '@oxog/log/transports';

export const logger: Logger = createLogger({
  transports: [streamTransport({ stream: new Writable() })],
});
export const plugin = redactPlugin();

// Types inlined from @oxog/types, @oxog/emitter and @oxog/pigment resolve without those packages
import type { LogContext, LoggerOptions } from '@oxog/log';
export const custom: NonNullable<LoggerOptions['plugins']>[number] = {
  name: 'custom',
  version: '1.0.0',
  install(kernel) {
    const context: LogContext = kernel.getContext();
    const red: string = context.pigment.red.bold('x');
    context.emitter.on('log', (entry) => void entry.msg);
    void red;
  },
};
logger.use(custom);

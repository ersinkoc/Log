import { Writable } from 'node:stream';
import { createLogger, type Logger } from '@oxog/log';
import { redactPlugin } from '@oxog/log/plugins';
import { streamTransport } from '@oxog/log/transports';

export const logger: Logger = createLogger({ transports: [streamTransport({ stream: new Writable() })] });
export const plugin = redactPlugin();

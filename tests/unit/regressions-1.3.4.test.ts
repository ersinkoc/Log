/**
 * Regression tests for errors thrown by user callbacks (fixed after 1.3.3).
 * Each block failed against 1.3.3.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { createLogger } from '../../src/logger.js';
import type { LogContext, Transport } from '../../src/types.js';
import type { Plugin } from '@oxog/types';

afterEach(() => {
  vi.restoreAllMocks();
  vi.doUnmock('../../src/utils/env.js');
  vi.resetModules();
});

function plugin(name: string, hooks: Partial<Plugin<LogContext>>): Plugin<LogContext> {
  return { name, version: '1.0.0', install: () => undefined, ...hooks };
}

const silent: Transport = { name: 'memory', write: () => undefined };

describe('plugin onDestroy failures are reported', () => {
  it('unregister(): to the plugin onError, else console.error', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const handled: string[] = [];
    const log = createLogger({ transports: [silent] });
    log.use(
      plugin('handled', {
        onDestroy: () => {
          throw new Error('handled failure');
        },
        onError: (error) => void handled.push(error.message),
      })
    );
    log.use(
      plugin('unhandled', {
        onDestroy: () => Promise.reject(new Error('async failure')),
      })
    );

    expect(log.unregister('handled')).toBe(true);
    expect(log.unregister('unhandled')).toBe(true);
    await new Promise((resolve) => setImmediate(resolve));

    expect(handled).toEqual(['handled failure']);
    expect(consoleError).toHaveBeenCalledWith(
      '[@oxog/log] Plugin "unhandled" failed:',
      expect.objectContaining({ message: 'async failure' })
    );
  });

  it('unregister(): an onError that throws is reported to console.error', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const received: unknown[] = [];
    const log = createLogger({ transports: [silent] });
    log.use(
      plugin('fragile', {
        onDestroy: () => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- a non-Error value is wrapped
          throw 'string failure';
        },
        onError: (error) => {
          received.push(error);
          throw new Error('onError failed');
        },
      })
    );

    expect(log.unregister('fragile')).toBe(true);

    expect(received).toEqual([new Error('string failure')]);
    expect(consoleError).toHaveBeenCalledWith(
      '[@oxog/log] onError of plugin "fragile" threw:',
      expect.objectContaining({ message: 'onError failed' })
    );
  });

  it('close(): a plugin without onError is reported to console.error', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = createLogger({ transports: [silent] });
    log.use(
      plugin('broken', {
        onDestroy: () => {
          throw new Error('destroy failure');
        },
      })
    );

    const handled: string[] = [];
    log.use(
      plugin('handled', {
        onDestroy: () => {
          throw new Error('handled failure');
        },
        onError: (error) => void handled.push(error.message),
      })
    );

    await log.close();

    expect(handled).toEqual(['handled failure']);
    expect(consoleError).toHaveBeenCalledTimes(1);
    expect(consoleError).toHaveBeenCalledWith(
      '[@oxog/log] Plugin "broken" failed:',
      expect.objectContaining({ message: 'destroy failure' })
    );
  });
});

describe('event listener errors', () => {
  it("go to console.error, not to 'error' listeners with the wrong payload", () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const errorEvents: unknown[] = [];
    const log = createLogger({ transports: [silent], sync: { info: true } });
    log.on('error', (payload) => void errorEvents.push(payload));
    log.on('log', () => {
      throw new Error('listener failed');
    });

    log.info('message');

    expect(errorEvents).toEqual([]);
    expect(consoleError).toHaveBeenCalledWith(
      "[@oxog/log] 'log' listener threw:",
      expect.objectContaining({ message: 'listener failed' })
    );
  });
});

describe('transport errors in the browser', () => {
  it("go to console.error when nobody listens on 'error'", async () => {
    vi.doMock('../../src/utils/env.js', async (importOriginal) => ({
      ...(await importOriginal<object>()),
      isNode: () => false,
    }));
    const { createLogger: createBrowserLogger } = await import('../../src/logger.js');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const log = createBrowserLogger({
      transports: [
        {
          name: 'beacon',
          write: () => {
            throw new Error('quota exceeded');
          },
        },
      ],
      sync: { info: true },
    });

    log.info('message');

    expect(consoleError).toHaveBeenCalledWith(
      '[@oxog/log] Transport beacon failed:',
      expect.objectContaining({ message: 'quota exceeded' })
    );
  });
});

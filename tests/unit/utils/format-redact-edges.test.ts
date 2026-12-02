/**
 * Formatting and redaction helpers: values and options the main tests skip.
 */
import { describe, it, expect } from 'vitest';
import { formatErrorBlock, formatPretty, safeStringify } from '../../../src/utils/format.js';
import {
  autoRedact,
  createRedactingReplacer,
  stringifyWithRedaction,
} from '../../../src/utils/redact.js';
import type { LogEntry } from '../../../src/types.js';
import type { Pigment } from '@oxog/pigment';

const tag =
  (name: string) =>
  (text: string): string =>
    `<${name}>${text}</${name}>`;
const fakePigment = {
  gray: tag('gray'),
  dim: tag('dim'),
  red: tag('red'),
  blue: tag('blue'),
} as unknown as Pigment;

describe('safeStringify', () => {
  it('writes a Date without toJSON as an ISO string', () => {
    const date = new Date(0) as Omit<Date, 'toJSON'> & { toJSON?: unknown };
    date.toJSON = undefined;
    expect(safeStringify({ date })).toBe('{"date":"1970-01-01T00:00:00.000Z"}');
  });
});

describe('formatPretty', () => {
  const base: LogEntry = { level: 30, levelName: 'info', time: 0, msg: '' };

  it('colours the source location, extra data and stack', () => {
    const line = formatPretty(
      {
        ...base,
        msg: 'hi',
        file: 'a.ts',
        line: 3,
        user: 1,
        err: { name: 'E', message: 'm', stack: 'E: m' },
      },
      fakePigment,
      { timestamp: false }
    );
    expect(line).toBe(
      '<blue>INFO </blue> <dim>(a.ts:3)</dim> hi <dim>{"user":1}</dim> \n<red>E: m</red>'
    );
  });

  it('shows a file without a line number and omits an empty message', () => {
    expect(formatPretty({ ...base, file: 'a.ts' }, undefined, { timestamp: false })).toBe(
      'INFO  (a.ts)'
    );
  });
});

describe('createRedactingReplacer', () => {
  it('matches leading and trailing wildcards and passes other primitives through', () => {
    const json = JSON.stringify(
      { a: { token: 't', keep: 1 }, user: { name: 'n' } },
      createRedactingReplacer(['*.token', 'user.*'])
    );
    expect(json).toBe('{"a":{"token":"[REDACTED]","keep":1},"user":{"name":"[REDACTED]"}}');
  });
});

describe('stringifyWithRedaction', () => {
  it('accepts a root whose toJSON() returns a primitive', () => {
    expect(stringifyWithRedaction({ toJSON: () => 'plain' }, ['password'])).toBe('"plain"');
  });

  it('converts BigInt, Error and RegExp values', () => {
    const out = JSON.parse(
      stringifyWithRedaction({ n: 10n, re: /x/g, err: new Error('boom') }, ['password'])
    ) as Record<string, Record<string, unknown> | string>;
    expect(out.n).toBe('10');
    expect(out.re).toBe('/x/g');
    expect(out.err).toMatchObject({ name: 'Error', message: 'boom' });
  });
});

describe('autoRedact', () => {
  it('skips primitive array items and redacts objects inside arrays', () => {
    expect(autoRedact({ list: ['plain', { password: 'p' }] })).toEqual({
      list: ['plain', { password: '[REDACTED]' }],
    });
  });
});

describe('formatErrorBlock', () => {
  type Err = NonNullable<LogEntry['err']>;

  it('shows nothing beyond the message for a bare error', () => {
    expect(formatErrorBlock(undefined)).toBeUndefined();
    expect(formatErrorBlock({ name: 'E', message: 'm' })).toBeUndefined();
  });

  it('describes an error without a stack, with an object code and a non-string name', () => {
    expect(formatErrorBlock({ name: 'E', message: 'm', code: 'C' })).toBe('E: m\ncode: C');
    const odd = { name: 1, message: 2, code: { n: 1 } } as unknown as Err;
    expect(formatErrorBlock(odd)).toBe('Error: \ncode: {"n":1}');
  });

  it('marks repeated causes and cuts long chains', () => {
    const self = { name: 'E', message: 'm' } as Err;
    self.cause = self;
    expect(formatErrorBlock(self)).toBe('E: m\nCaused by: [Circular]');
    expect(formatErrorBlock({ name: 'E', message: 'm', cause: '[Circular]' })).toBe(
      'E: m\nCaused by: [Circular]'
    );

    let deep: Record<string, unknown> = { message: 'd0' };
    for (let i = 1; i < 30; i++) deep = { message: `d${i}`, cause: deep };
    const block = formatErrorBlock({ name: 'E', message: 'top', cause: deep })!;
    expect(block.split('\n')).toHaveLength(12);
    expect(block.endsWith('Caused by: ...')).toBe(true);
  });

  it('writes non-error causes as text or JSON', () => {
    expect(formatErrorBlock({ name: 'E', message: 'm', cause: { reason: 'x' } })).toBe(
      'E: m\nCaused by: {"reason":"x"}'
    );
    expect(formatErrorBlock({ name: 'E', message: 'm', cause: null })).toBe(
      'E: m\nCaused by: null'
    );
  });

  it('is coloured as one block by formatPretty', () => {
    const line = formatPretty(
      {
        level: 50,
        levelName: 'error',
        time: 0,
        msg: '',
        err: { name: 'E', message: 'm', code: 'C' },
      },
      fakePigment,
      { timestamp: false }
    );
    expect(line.endsWith('\n<red>E: m\ncode: C</red>')).toBe(true);
  });
});

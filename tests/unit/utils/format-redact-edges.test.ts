/**
 * Formatting and redaction helpers: values and options the main tests skip.
 */
import { describe, it, expect } from 'vitest';
import { formatPretty, safeStringify } from '../../../src/utils/format.js';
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

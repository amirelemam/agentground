import { describe, expect, it } from 'vitest';
import type { InputDef } from '../src/core/agent.js';
import { defaultValues, reconcileValues, slugify, uniqueId, validateValues } from '../src/core/inputs.js';

const inputs: InputDef[] = [
  { id: 's', type: 'string', default: 'hi' },
  { id: 't', type: 'text' },
  { id: 'n', type: 'number', default: 3 },
  { id: 'b', type: 'boolean' },
  { id: 'c', type: 'select', options: ['x', 'y'], default: 'y' },
];

describe('defaultValues', () => {
  it('uses declared defaults, false for boolean, and nothing for the rest', () => {
    expect(defaultValues({ inputs })).toEqual({ s: 'hi', n: 3, b: false, c: 'y' });
  });

  it('treats missing inputs as empty', () => {
    expect(defaultValues({})).toEqual({});
  });
});

describe('validateValues', () => {
  it('reports a string given for a number field', () => {
    expect(validateValues({ inputs: [{ id: 'n', type: 'number' }] }, { n: 'x' })).toEqual([{ key: 'n', message: 'must be a number' }]);
  });

  it('reports a select value that is not in options', () => {
    expect(validateValues({ inputs: [{ id: 'c', type: 'select', options: ['x'] }] }, { c: 'z' })).toEqual([
      { key: 'c', message: 'must be one of the options' },
    ]);
  });

  it('reports a required input that is missing or an empty string', () => {
    const agent = { inputs: [{ id: 's', type: 'string' as const, required: true }] };
    expect(validateValues(agent, {})).toEqual([{ key: 's', message: 'required' }]);
    expect(validateValues(agent, { s: '' })).toEqual([{ key: 's', message: 'required' }]);
  });

  it('accepts false for a required boolean', () => {
    expect(validateValues({ inputs: [{ id: 'b', type: 'boolean', required: true }] }, { b: false })).toEqual([]);
  });

  it('reports nothing for an optional missing value or missing inputs', () => {
    expect(validateValues({ inputs }, {})).toEqual([]);
    expect(validateValues({}, { a: 1 })).toEqual([]);
  });
});

describe('reconcileValues', () => {
  it('keeps existing entries, adds defaults for new inputs and drops the rest', () => {
    const out = reconcileValues({ inputs: [{ id: 's', type: 'string' }, { id: 'n', type: 'number', default: 3 }] }, { s: 'mine', gone: 1 });
    expect(out).toEqual({ s: 'mine', n: 3 });
  });
});

describe('slugify', () => {
  it.each([
    ['a coffee shop', 'a-coffee-shop'],
    ['  Mixed CASE  ', 'mixed-case'],
    ['Hello, World!!', 'hello-world'],
    ['--a__b--', 'a-b'],
    ['2nd place', '_2nd-place'],
    ['café', 'caf'],
    ['日本語', ''],
    ['', ''],
    ['!!!', ''],
  ])('turns %j into %j', (name, id) => {
    expect(slugify(name)).toBe(id);
  });
});

describe('uniqueId', () => {
  it('returns the id when it is free', () => {
    expect(uniqueId('topic', ['other'])).toBe('topic');
  });
  it('appends the first free numeric suffix starting at 2', () => {
    expect(uniqueId('topic', ['topic', 'topic-2'])).toBe('topic-3');
  });
});

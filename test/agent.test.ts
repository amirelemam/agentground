import { describe, expect, it } from 'vitest';
import { agentSchema, sanitizeAgent } from '../src/core/agent.js';

const template = { name: '', description: '', model: '', system: '', inputs: [], steps: [] };

function issuePaths(value: unknown) {
  const r = agentSchema.safeParse(value);
  return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
}

describe('agentSchema', () => {
  it('accepts an agent with only model', () => {
    expect(agentSchema.safeParse({ model: 'x' }).success).toBe(true);
  });

  it('rejects an empty model', () => {
    expect(issuePaths({ model: '' })).toEqual(['model']);
  });

  it('rejects a missing model', () => {
    expect(issuePaths({})).toEqual(['model']);
  });

  it('fails the new-agent template only on model', () => {
    expect(issuePaths(template)).toEqual(['model']);
  });

  it('accepts empty name, system, steps and inputs', () => {
    expect(agentSchema.safeParse({ ...template, model: 'x' }).success).toBe(true);
  });

  it('rejects a name over 100 chars', () => {
    expect(issuePaths({ model: 'x', name: 'a'.repeat(101) })).toEqual(['name']);
  });

  it.each(['1x', 'a b', '-a'])('rejects input id %s', (id) => {
    expect(issuePaths({ model: 'x', inputs: [{ id, type: 'string' }] })).toEqual(['inputs.0.id']);
  });

  it('rejects duplicate input ids at the second entry', () => {
    const inputs = [{ id: 'a', type: 'string' }, { id: 'a', type: 'text' }];
    expect(issuePaths({ model: 'x', inputs })).toEqual(['inputs.1.id']);
  });

  it('rejects duplicate step ids at the second entry', () => {
    const steps = [{ id: 'a', prompt: 'p' }, { id: 'a', prompt: 'q' }];
    expect(issuePaths({ model: 'x', steps })).toEqual(['steps.1.id']);
  });

  it('rejects a select without options', () => {
    expect(issuePaths({ model: 'x', inputs: [{ id: 'a', type: 'select' }] })).toEqual(['inputs.0.options']);
  });

  it('rejects options on a string input', () => {
    expect(issuePaths({ model: 'x', inputs: [{ id: 'a', type: 'string', options: ['a'] }] })).toEqual(['inputs.0.options']);
  });

  it('rejects a default of the wrong type', () => {
    expect(issuePaths({ model: 'x', inputs: [{ id: 'a', type: 'number', default: 'one' }] })).toEqual(['inputs.0.default']);
  });

  it('rejects a select default that is not in options', () => {
    const inputs = [{ id: 'a', type: 'select', options: ['a', 'b'], default: 'c' }];
    expect(issuePaths({ model: 'x', inputs })).toEqual(['inputs.0.default']);
  });

  it('accepts unknown keys at top level and in entries', () => {
    const agent = { model: 'x', extra: 1, inputs: [{ id: 'a', type: 'string', foo: 1 }], steps: [{ id: 's', prompt: 'p', bar: 2 }] };
    expect(agentSchema.safeParse(agent).success).toBe(true);
  });

  it('applies no defaults', () => {
    const r = agentSchema.parse({ model: 'x' });
    expect(r).toEqual({ model: 'x' });
    expect('inputs' in r).toBe(false);
  });
});

describe('id pattern', () => {
  const withInput = (id: string) => ({ model: 'x', inputs: [{ id, type: 'string' }] });
  const message = (id: string) => {
    const r = agentSchema.safeParse(withInput(id));
    return r.success ? null : r.error.issues[0]!.message;
  };

  it('accepts a hyphenated id', () => {
    expect(agentSchema.safeParse(withInput('a-coffee-shop')).success).toBe(true);
  });

  it.each(['a coffee shop', '1x'])('rejects %j with the hyphen-aware message', (id) => {
    expect(message(id)).toBe('must contain only letters, numbers, hyphens and underscores (no spaces), and not start with a number');
  });
});

describe('sanitizeAgent', () => {
  const ok = (raw: unknown) => {
    const r = sanitizeAgent(raw);
    if ('error' in r) throw new Error(r.error);
    return r;
  };

  it('drops unknown top-level keys', () => {
    const r = ok({ model: 'm', instructions: 'a', mywwesomekey: 1 });
    expect(r.agent).toEqual({ model: 'm' });
    expect(r.dropped.map((d) => d.path)).toEqual(['instructions', 'mywwesomekey']);
  });

  it('leaves run values out of the agent without reporting them as dropped', () => {
    const r = ok({ model: 'm', values: { topic: 'cats' } });
    expect(r.agent).toEqual({ model: 'm' });
    expect(r.dropped).toEqual([]);
  });

  it('drops a known key with the wrong type', () => {
    const r = ok({ model: 'm', system: [] });
    expect(r.agent).toEqual({ model: 'm' });
    expect(r.dropped.map((d) => d.path)).toEqual(['system']);
  });

  it('drops inputs given as an object whole', () => {
    const r = ok({ model: 'm', inputs: {} });
    expect(r.agent).toEqual({ model: 'm' });
    expect(r.dropped.map((d) => d.path)).toEqual(['inputs']);
  });

  it('keeps the first of duplicate input ids', () => {
    const r = ok({ model: 'm', inputs: [{ id: 'a', type: 'string' }, { id: 'a', type: 'text' }] });
    expect(r.agent.inputs).toEqual([{ id: 'a', type: 'string' }]);
    expect(r.dropped.map((d) => d.path)).toEqual(['inputs[1]']);
  });

  it('keeps the first of duplicate step ids', () => {
    const r = ok({ model: 'm', steps: [{ id: 'a', prompt: 'p' }, { id: 'a', prompt: 'q' }] });
    expect(r.agent.steps).toEqual([{ id: 'a', prompt: 'p' }]);
  });

  it('drops an invalid entry and keeps valid siblings', () => {
    const r = ok({ model: 'm', inputs: [{ id: '1x', type: 'string' }, { id: 'b', type: 'string' }, 'junk', { id: 'c', type: 'nope' }] });
    expect(r.agent.inputs).toEqual([{ id: 'b', type: 'string' }]);
    expect(r.dropped).toHaveLength(3);
  });

  it('drops a wrong optional field from the entry only', () => {
    const r = ok({ model: 'm', inputs: [{ id: 'a', type: 'string', label: 5, required: 'yes' }] });
    expect(r.agent.inputs).toEqual([{ id: 'a', type: 'string' }]);
    expect(r.dropped.map((d) => d.path)).toEqual(['inputs[0].label', 'inputs[0].required']);
  });

  it('drops options on a non-select but keeps the entry', () => {
    const r = ok({ model: 'm', inputs: [{ id: 'a', type: 'string', options: ['x'] }] });
    expect(r.agent.inputs).toEqual([{ id: 'a', type: 'string' }]);
    expect(r.dropped.map((d) => d.path)).toEqual(['inputs[0].options']);
  });

  it('drops a default that is not in options but keeps the entry', () => {
    const r = ok({ model: 'm', inputs: [{ id: 'a', type: 'select', options: ['x'], default: 'y' }] });
    expect(r.agent.inputs).toEqual([{ id: 'a', type: 'select', options: ['x'] }]);
    expect(r.dropped.map((d) => d.path)).toEqual(['inputs[0].default']);
  });

  it('drops a select with no valid options', () => {
    const r = ok({ model: 'm', inputs: [{ id: 'a', type: 'select', options: [1] }, { id: 'b', type: 'select' }] });
    expect(r.agent.inputs).toEqual([]);
  });

  it('drops a step with an empty prompt', () => {
    const r = ok({ model: 'm', steps: [{ id: 'a', prompt: '' }, { id: 'b', prompt: 'p' }] });
    expect(r.agent.steps).toEqual([{ id: 'b', prompt: 'p' }]);
  });

  it('drops unknown keys inside entries', () => {
    const r = ok({ model: 'm', inputs: [{ id: 'a', type: 'string', foo: 1 }], steps: [{ id: 's', prompt: 'p', bar: 1 }] });
    expect(r.agent.inputs).toEqual([{ id: 'a', type: 'string' }]);
    expect(r.agent.steps).toEqual([{ id: 's', prompt: 'p' }]);
    expect(r.dropped.map((d) => d.path)).toEqual(['inputs[0].foo', 'steps[0].bar']);
  });

  it('keeps empty inputs and steps arrays', () => {
    expect(ok({ model: 'm', inputs: [], steps: [] }).agent).toEqual({ model: 'm', inputs: [], steps: [] });
  });

  it.each([{}, { model: '' }, { model: 3 }])('returns an error for model in %j', (raw) => {
    expect(sanitizeAgent(raw)).toHaveProperty('error');
  });

  it.each([[], null, 'x', 5])('returns an error for root %j', (raw) => {
    expect(sanitizeAgent(raw)).toHaveProperty('error');
  });

  it('returns a valid agent unchanged with nothing dropped', () => {
    const agent = {
      name: 'n',
      description: '',
      model: 'm',
      system: 's',
      inputs: [
        { id: 'a', label: 'A', type: 'select', required: true, default: 'x', options: ['x', 'y'] },
        { id: 'b', type: 'number', default: 2 },
        { id: 'c', type: 'boolean', default: false },
      ],
      steps: [{ id: 's1', prompt: 'p' }],
    };
    const r = ok(agent);
    expect(r.agent).toEqual(agent);
    expect(Object.keys(r.agent)).toEqual(Object.keys(agent));
    expect(r.dropped).toEqual([]);
  });
});

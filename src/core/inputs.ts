import type { InputDef } from './agent.js';

export type Values = Record<string, string | number | boolean>;
type WithInputs = { inputs?: InputDef[] };

export function defaultValues(agent: WithInputs): Values {
  const values: Values = {};
  for (const input of agent.inputs ?? []) {
    if (input.default !== undefined) values[input.id] = input.default;
    else if (input.type === 'boolean') values[input.id] = false;
  }
  return values;
}

function mismatch(input: InputDef, value: unknown): string | null {
  switch (input.type) {
    case 'string':
    case 'text':
      return typeof value === 'string' ? null : 'must be a string';
    case 'number':
      return typeof value === 'number' ? null : 'must be a number';
    case 'boolean':
      return typeof value === 'boolean' ? null : 'must be true or false';
    case 'select':
      return typeof value === 'string' && input.options?.includes(value) ? null : 'must be one of the options';
  }
}

export function validateValues(agent: WithInputs, values: Record<string, unknown>): { key: string; message: string }[] {
  const out: { key: string; message: string }[] = [];
  for (const input of agent.inputs ?? []) {
    const value = values[input.id];
    if (value === undefined || value === '') {
      if (input.required) out.push({ key: input.id, message: 'required' });
      continue;
    }
    const message = mismatch(input, value);
    if (message) out.push({ key: input.id, message });
  }
  return out;
}

export function reconcileValues(agent: WithInputs, values: Values): Values {
  const defaults = defaultValues(agent);
  const out: Values = {};
  for (const input of agent.inputs ?? []) {
    if (input.id in values) out[input.id] = values[input.id];
    else if (input.id in defaults) out[input.id] = defaults[input.id];
  }
  return out;
}

/** Derives an id (matching the agent id pattern) from a display name; '' when nothing usable is left. */
export function slugify(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return /^\d/.test(slug) ? `_${slug}` : slug;
}

/** Appends -2, -3, ... to `id` until it is not in `taken`. */
export function uniqueId(id: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let candidate = id;
  for (let n = 2; used.has(candidate); n++) candidate = `${id}-${n}`;
  return candidate;
}

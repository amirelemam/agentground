import { z } from 'zod';

const ID_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;

export const INPUT_TYPES = ['string', 'text', 'number', 'boolean', 'select'] as const;

const idSchema = z.string().regex(ID_PATTERN, 'must contain only letters, numbers, hyphens and underscores (no spaces), and not start with a number');
const modelSchema = z.string({ error: 'model is required' }).min(1, 'model is required');
const nameSchema = z.string().max(100);
const textSchema = z.string();
const inputTypeSchema = z.enum(INPUT_TYPES);
const defaultSchema = z.union([z.string(), z.number(), z.boolean()]);
const optionsSchema = z.array(z.string());
const promptSchema = z.string().min(1);

/** Returns a message when `value` is not a valid default for the given type/options, else null. */
function defaultProblem(type: string, value: unknown, options: string[] | undefined): string | null {
  if (type === 'string' || type === 'text') return typeof value === 'string' ? null : `default must be a string for type ${type}`;
  if (type === 'number') return typeof value === 'number' ? null : 'default must be a number';
  if (type === 'boolean') return typeof value === 'boolean' ? null : 'default must be a boolean';
  if (type === 'select') return typeof value === 'string' && options?.includes(value) ? null : 'default must be one of options';
  return null;
}

const inputSchema = z
  .looseObject({
    id: idSchema,
    label: z.string().optional(),
    type: inputTypeSchema,
    required: z.boolean().optional(),
    default: defaultSchema.optional(),
    options: optionsSchema.optional(),
  })
  .superRefine((input, ctx) => {
    if (input.type === 'select') {
      if (!input.options || input.options.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'select requires non-empty options', path: ['options'] });
      }
    } else if (input.options !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'options is only allowed on select', path: ['options'] });
    }
    if (input.default !== undefined) {
      const problem = defaultProblem(input.type, input.default, input.options);
      if (problem) ctx.addIssue({ code: 'custom', message: problem, path: ['default'] });
    }
  });

export const inputsSchema = z.array(inputSchema);

const stepSchema = z.looseObject({ id: idSchema, prompt: promptSchema });

export const agentSchema = z
  .looseObject({
    name: nameSchema.optional(),
    description: textSchema.optional(),
    model: modelSchema,
    system: textSchema.optional(),
    inputs: z.array(inputSchema).optional(),
    steps: z.array(stepSchema).optional(),
  })
  .superRefine((agent, ctx) => {
    for (const key of ['inputs', 'steps'] as const) {
      const seen = new Set<string>();
      (agent[key] ?? []).forEach((entry, i) => {
        if (seen.has(entry.id)) {
          ctx.addIssue({ code: 'custom', message: `duplicate id "${entry.id}"`, path: [key, i, 'id'] });
        }
        seen.add(entry.id);
      });
    }
  });

export type Agent = z.infer<typeof agentSchema>;
export type InputDef = NonNullable<Agent['inputs']>[number];

export type Dropped = { path: string; reason: string };

type Obj = Record<string, unknown>;

function isPlainObject(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function sanitizeInput(raw: unknown, path: string, dropped: Dropped[]): Obj | null {
  if (!isPlainObject(raw)) {
    dropped.push({ path, reason: 'not an object' });
    return null;
  }
  const typeOk = inputTypeSchema.safeParse(raw.type).success;
  const type = typeOk ? (raw.type as string) : undefined;
  const entry: Obj = {};
  let options: string[] | undefined;
  for (const key of Object.keys(raw)) {
    const value = raw[key];
    const drop = (reason: string) => dropped.push({ path: `${path}.${key}`, reason });
    if (key === 'id' || key === 'type') {
      entry[key] = value;
    } else if (key === 'label') {
      if (typeof value === 'string') entry.label = value;
      else drop('label must be a string');
    } else if (key === 'required') {
      if (typeof value === 'boolean') entry.required = value;
      else drop('required must be a boolean');
    } else if (key === 'options') {
      if (type !== 'select') drop('options is only allowed on select');
      else if (!optionsSchema.safeParse(value).success) drop('options must be an array of strings');
      else {
        options = value as string[];
        entry.options = value;
      }
    } else if (key !== 'default') {
      drop('unknown key');
    }
  }
  if (!idSchema.safeParse(raw.id).success) {
    dropped.push({ path, reason: 'invalid id' });
    return null;
  }
  if (!type) {
    dropped.push({ path, reason: 'unknown type' });
    return null;
  }
  if (type === 'select' && (!options || options.length === 0)) {
    dropped.push({ path, reason: 'select requires non-empty options' });
    return null;
  }
  if ('default' in raw) {
    const problem = defaultProblem(type, raw.default, options);
    if (problem) dropped.push({ path: `${path}.default`, reason: problem });
    else entry.default = raw.default;
  }
  // keep the author's key order
  return Object.fromEntries(Object.keys(raw).filter((k) => k in entry).map((k) => [k, entry[k]]));
}

function sanitizeStep(raw: unknown, path: string, dropped: Dropped[]): Obj | null {
  if (!isPlainObject(raw)) {
    dropped.push({ path, reason: 'not an object' });
    return null;
  }
  if (!idSchema.safeParse(raw.id).success) {
    dropped.push({ path, reason: 'invalid id' });
    return null;
  }
  if (!promptSchema.safeParse(raw.prompt).success) {
    dropped.push({ path, reason: 'prompt must be a non-empty string' });
    return null;
  }
  for (const key of Object.keys(raw)) {
    if (key !== 'id' && key !== 'prompt') dropped.push({ path: `${path}.${key}`, reason: 'unknown key' });
  }
  return Object.fromEntries(Object.keys(raw).filter((k) => k === 'id' || k === 'prompt').map((k) => [k, raw[k]]));
}

function sanitizeList(
  raw: unknown,
  key: string,
  sanitizeEntry: (raw: unknown, path: string, dropped: Dropped[]) => Obj | null,
  dropped: Dropped[],
): Obj[] | null {
  if (!Array.isArray(raw)) {
    dropped.push({ path: key, reason: `${key} must be an array` });
    return null;
  }
  const seen = new Set<string>();
  const out: Obj[] = [];
  raw.forEach((item, i) => {
    const entry = sanitizeEntry(item, `${key}[${i}]`, dropped);
    if (!entry) return;
    const id = entry.id as string;
    if (seen.has(id)) {
      dropped.push({ path: `${key}[${i}]`, reason: `duplicate id "${id}"` });
      return;
    }
    seen.add(id);
    out.push(entry);
  });
  return out;
}

/** Keeps only what is valid and reports every drop. Returns `{ error }` when `model` is unusable. */
export function sanitizeAgent(
  raw: unknown,
): { agent: { model: string } & Partial<Agent>; dropped: Dropped[] } | { error: string } {
  if (!isPlainObject(raw)) return { error: 'agent must be a JSON object' };
  if (!modelSchema.safeParse(raw.model).success) return { error: 'model is required' };

  const dropped: Dropped[] = [];
  const agent: Obj = {};
  for (const key of Object.keys(raw)) {
    const value = raw[key];
    if (key === 'model') {
      agent.model = value;
    } else if (key === 'name' || key === 'description' || key === 'system') {
      const schema = key === 'name' ? nameSchema : textSchema;
      const result = schema.safeParse(value);
      if (result.success) agent[key] = value;
      else dropped.push({ path: key, reason: result.error.issues[0]?.message ?? 'invalid' });
    } else if (key === 'inputs' || key === 'steps') {
      const list = sanitizeList(value, key, key === 'inputs' ? sanitizeInput : sanitizeStep, dropped);
      if (list) agent[key] = list;
    } else if (key === 'values') {
      // Run input values live in the editor text only; they are never saved to agent.json and never reported as dropped.
    } else {
      dropped.push({ path: key, reason: 'unknown key' });
    }
  }
  return { agent: agent as { model: string } & Partial<Agent>, dropped };
}

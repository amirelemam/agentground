import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Agent } from './agent.js';
import { validateValues, type Values } from './inputs.js';
import { MODELS, type ModelInfo } from './models.js';

export type ProviderResult = { requestPayload: unknown; text: string; inputTokens: number; outputTokens: number };
export type Provider = ((model: ModelInfo, prompt: string, system: string | undefined) => Promise<ProviderResult>) & {
  /** Returns a problem message when the provider cannot be called (for example a missing key), checked before a run starts. */
  preflight?: (model: ModelInfo) => string | undefined;
};

export type StepResult = {
  id: string;
  compiledPrompt: string;
  requestPayload: unknown;
  output: string;
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
};
export type RunResult = { id: string; model: string; values: Values; steps: StepResult[]; error?: string };

/** The agent cannot be run as written; nothing is called or written. */
export class RunError extends Error {}

const VARIABLE = /\{\{\s*([^{}]*?)\s*\}\}/g;

function compile(prompt: string, values: Values, inputIds: Set<string>, outputs: Map<string, string>, stepIds: string[]): string {
  return prompt.replace(VARIABLE, (_match, name: string) => {
    const ref = /^steps\.([A-Za-z_][A-Za-z0-9_-]*)\.output$/.exec(name);
    if (ref) {
      const stepId = ref[1]!;
      if (!stepIds.includes(stepId)) throw new RunError(`unknown step "${stepId}" in {{${name}}}`);
      const output = outputs.get(stepId);
      if (output === undefined) throw new RunError(`{{${name}}} must refer to an earlier step`);
      return output;
    }
    if (!inputIds.has(name)) throw new RunError(`unknown variable "${name}"`);
    return String(values[name] ?? '');
  });
}

export async function runAgent(opts: {
  agent: { model: string } & Partial<Agent>;
  values: Values;
  id: string;
  dataDir: string;
  provider: Provider;
}): Promise<RunResult> {
  const { agent, values, id, dataDir, provider } = opts;
  const model = MODELS.find((m) => m.id === agent.model);
  if (!model) throw new RunError(`unknown model "${agent.model}"`);
  if (model.provider !== 'anthropic') throw new RunError(`${model.provider} is not supported yet`);
  const providerProblem = provider.preflight?.(model);
  if (providerProblem) throw new RunError(providerProblem);
  const steps = agent.steps ?? [];
  if (steps.length === 0) throw new RunError('the agent needs at least one step');
  const problems = validateValues(agent, values);
  if (problems.length > 0) throw new RunError(problems.map((p) => `${p.key}: ${p.message}`).join('; '));

  // Dry-run every prompt with placeholder step outputs so variable and reference errors surface before any provider call.
  const inputIds = new Set((agent.inputs ?? []).map((i) => i.id));
  const stepIds = steps.map((s) => s.id);
  const outputs = new Map<string, string>();
  const probe = new Map<string, string>();
  for (const step of steps) {
    compile(step.prompt, values, inputIds, probe, stepIds);
    probe.set(step.id, '');
  }

  const result: RunResult = { id, model: agent.model, values, steps: [] };
  for (const step of steps) {
    const compiledPrompt = compile(step.prompt, values, inputIds, outputs, stepIds);
    const started = performance.now();
    try {
      const res = await provider(model, compiledPrompt, agent.system);
      outputs.set(step.id, res.text);
      result.steps.push({
        id: step.id,
        compiledPrompt,
        requestPayload: res.requestPayload,
        output: res.text,
        inputTokens: res.inputTokens,
        outputTokens: res.outputTokens,
        latencyMs: Math.round(performance.now() - started),
      });
    } catch (err) {
      result.error = `step "${step.id}": ${(err as Error).message}`;
      break;
    }
  }

  const dir = path.join(dataDir, 'runs', id);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await writeFile(path.join(dir, 'result.json'), JSON.stringify(result, null, 2));
  return result;
}

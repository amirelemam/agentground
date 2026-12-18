import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { RunError, runAgent, type Provider } from '../src/core/run.js';

const ID = '20260101-000000-abcd';
let dataDir: string;

beforeEach(() => {
  dataDir = path.join(mkdtempSync(path.join(tmpdir(), 'agentground-run-')), '.agentground');
});

// echoes the prompt back, so chained steps are visible in the output
const echo: Provider = async (_model, prompt) => ({
  requestPayload: { prompt },
  text: `out(${prompt})`,
  inputTokens: 10,
  outputTokens: 20,
});

const agent = {
  model: 'anthropic-sonnet-5-5',
  inputs: [{ id: 'topic', type: 'string' as const, required: true }],
  steps: [
    { id: 'write', prompt: 'Write about {{topic}}' },
    { id: 'refine', prompt: 'Improve: {{steps.write.output}}' },
  ],
};

const run = (a: object, values: Record<string, string | number | boolean>, provider: Provider = echo) =>
  runAgent({ agent: a as never, values, id: ID, dataDir, provider });

const resultPath = () => path.join(dataDir, 'runs', ID, 'result.json');

describe('runAgent', () => {
  it('substitutes inputs, chains step output into the next prompt, and records tokens and latency', async () => {
    const result = await run(agent, { topic: 'cats' });
    expect(result.steps.map((s) => s.compiledPrompt)).toEqual(['Write about cats', 'Improve: out(Write about cats)']);
    expect(result.steps[1]).toMatchObject({
      id: 'refine',
      requestPayload: { prompt: 'Improve: out(Write about cats)' },
      output: 'out(Improve: out(Write about cats))',
      inputTokens: 10,
      outputTokens: 20,
    });
    expect(result.steps[0]!.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it('writes result.json with the input values and the steps', async () => {
    await run(agent, { topic: 'cats' });
    const written = JSON.parse(readFileSync(resultPath(), 'utf8'));
    expect(written.values).toEqual({ topic: 'cats' });
    expect(written.steps).toHaveLength(2);
    expect(written.error).toBeUndefined();
  });

  it('passes the agent system prompt to the provider', async () => {
    let seen: string | undefined;
    await run({ ...agent, system: 'Be brief' }, { topic: 'x' }, async (_m, _p, system) => {
      seen = system;
      return { requestPayload: {}, text: '', inputTokens: 0, outputTokens: 0 };
    });
    expect(seen).toBe('Be brief');
  });

  it('writes result.json with an error field and the finished steps when the provider fails', async () => {
    let calls = 0;
    const flaky: Provider = async (m, p, s) => {
      if (++calls === 2) throw new Error('boom');
      return echo(m, p, s);
    };
    const result = await run(agent, { topic: 'cats' }, flaky);
    expect(result.error).toBe('step "refine": boom');
    expect(result.steps).toHaveLength(1);
    expect(JSON.parse(readFileSync(resultPath(), 'utf8')).error).toBe('step "refine": boom');
  });

  it('refuses to start when the provider preflight reports a problem, without calling it or writing result.json', async () => {
    let called = false;
    const noKey: Provider = Object.assign(
      async () => {
        called = true;
        return { requestPayload: {}, text: '', inputTokens: 0, outputTokens: 0 };
      },
      { preflight: () => 'ANTHROPIC_API_KEY is not set' },
    );
    await expect(run(agent, { topic: 'cats' }, noKey)).rejects.toThrow('ANTHROPIC_API_KEY is not set');
    expect(called).toBe(false);
    expect(existsSync(resultPath())).toBe(false);
  });

  it('compiles hyphenated input and step references', async () => {
    const hyphenated = {
      model: 'anthropic-sonnet-5-5',
      inputs: [{ id: 'a-coffee-shop', type: 'string' as const }],
      steps: [
        { id: 'my-step', prompt: 'Visit {{a-coffee-shop}}' },
        { id: 'next', prompt: 'Then: {{steps.my-step.output}}' },
      ],
    };
    const result = await run(hyphenated, { 'a-coffee-shop': 'Blue Bottle' });
    expect(result.steps.map((s) => s.compiledPrompt)).toEqual(['Visit Blue Bottle', 'Then: out(Visit Blue Bottle)']);
  });

  describe('validation (nothing is written)', () => {
    const cases: [string, object, Record<string, string>, RegExp][] = [
      ['unknown model', { ...agent, model: 'nope' }, { topic: 'x' }, /unknown model/],
      ['unsupported provider', { ...agent, model: 'openai-gpt-5' }, { topic: 'x' }, /openai is not supported yet/],
      ['no steps', { ...agent, steps: [] }, { topic: 'x' }, /at least one step/],
      ['missing required input', agent, {}, /topic: required/],
      ['unknown variable', { ...agent, steps: [{ id: 'a', prompt: '{{nope}}' }] }, { topic: 'x' }, /unknown variable "nope"/],
      ['reference to an unknown step', { ...agent, steps: [{ id: 'a', prompt: '{{steps.zzz.output}}' }] }, { topic: 'x' }, /unknown step "zzz"/],
      ['reference to itself', { ...agent, steps: [{ id: 'a', prompt: '{{steps.a.output}}' }] }, { topic: 'x' }, /earlier step/],
      [
        'reference to a later step',
        { ...agent, steps: [{ id: 'a', prompt: '{{steps.b.output}}' }, { id: 'b', prompt: 'hi' }] },
        { topic: 'x' },
        /earlier step/,
      ],
    ];

    it.each(cases)('rejects %s', async (_name, a, values, message) => {
      await expect(run(a, values)).rejects.toThrow(message);
      await expect(run(a, values)).rejects.toBeInstanceOf(RunError);
      expect(existsSync(resultPath())).toBe(false);
    });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODELS } from '../src/core/models.js';
import { anthropicProvider, buildRequest, parseResponse } from '../src/providers/anthropic.js';

const sonnet = MODELS.find((m) => m.id === 'anthropic-sonnet-5-5')!;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('buildRequest', () => {
  it('maps the neutral model id to the API id and sends only model, max_tokens and messages', () => {
    expect(buildRequest(sonnet, 'Hello', undefined)).toEqual({
      model: 'claude-sonnet-5-5',
      max_tokens: 4096,
      messages: [{ role: 'user', content: 'Hello' }],
    });
  });

  it('adds the system prompt when the agent has one', () => {
    expect(buildRequest(sonnet, 'Hello', 'Be brief')).toMatchObject({ system: 'Be brief' });
  });

  it('never sends temperature, top_p or top_k', () => {
    const body = buildRequest(sonnet, 'Hello', 'Be brief');
    for (const key of ['temperature', 'top_p', 'top_k']) expect(body).not.toHaveProperty(key);
  });
});

describe('parseResponse', () => {
  it('joins text blocks and reads input and output tokens from usage', () => {
    const json = {
      content: [
        { type: 'text', text: 'Hi ' },
        { type: 'text', text: 'there' },
      ],
      usage: { input_tokens: 12, output_tokens: 5 },
    };
    expect(parseResponse(json)).toEqual({ text: 'Hi there', inputTokens: 12, outputTokens: 5 });
  });

  it('ignores non-text blocks', () => {
    const json = { content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: 'Hi' }], usage: { input_tokens: 1, output_tokens: 2 } };
    expect(parseResponse(json).text).toBe('Hi');
  });
});

describe('anthropicProvider', () => {
  const ok = { content: [{ type: 'text', text: 'Hello!' }], usage: { input_tokens: 3, output_tokens: 2 } };

  it('POSTs to /v1/messages with key and version headers and returns the normalized result and body', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    const fake = vi.fn(async () => Response.json(ok));
    const result = await anthropicProvider(fake as unknown as typeof fetch)(sonnet, 'Hello', undefined);

    const [url, init] = fake.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ 'x-api-key': 'sk-test', 'anthropic-version': '2026-10-21', 'content-type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'claude-sonnet-5-5',
      max_tokens: 4096,
      messages: [{ role: 'user', content: 'Hello' }],
    });
    expect(result).toEqual({
      requestPayload: { model: 'claude-sonnet-5-5', max_tokens: 4096, messages: [{ role: 'user', content: 'Hello' }] },
      text: 'Hello!',
      inputTokens: 3,
      outputTokens: 2,
    });
    expect(JSON.stringify(result)).not.toContain('sk-test');
  });

  it('fails with a clear error when ANTHROPIC_API_KEY is not set', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    const fake = vi.fn();
    await expect(anthropicProvider(fake as unknown as typeof fetch)(sonnet, 'Hi', undefined)).rejects.toThrow(/ANTHROPIC_API_KEY/);
    expect(fake).not.toHaveBeenCalled();
  });

  it('fails with the API error message on a non-2xx response', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    const fake = vi.fn(async () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 }));
    await expect(anthropicProvider(fake as unknown as typeof fetch)(sonnet, 'Hi', undefined)).rejects.toThrow('Anthropic API 401: invalid x-api-key');
  });
});

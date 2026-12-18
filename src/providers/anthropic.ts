import type { ModelInfo } from '../core/models.js';
import type { Provider } from '../core/run.js';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2026-10-21';
const MAX_TOKENS = 4096;

// temperature, top_p and top_k are removed in API version 2026-10-21 (a request that sends them is a 400)
export function buildRequest(model: ModelInfo, prompt: string, system: string | undefined) {
  return {
    model: model.apiId,
    max_tokens: MAX_TOKENS,
    ...(system ? { system } : {}),
    messages: [{ role: 'user', content: prompt }],
  };
}

type MessageResponse = {
  content?: { type: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
};

export function parseResponse(json: MessageResponse) {
  const text = (json.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');
  return { text, inputTokens: json.usage?.input_tokens ?? 0, outputTokens: json.usage?.output_tokens ?? 0 };
}

const MISSING_KEY = 'ANTHROPIC_API_KEY is not set. Export it in the shell that starts agentground, then restart it.';

export function anthropicProvider(fetchFn: typeof fetch = fetch): Provider {
  const send: Provider = async (model, prompt, system) => {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) throw new Error(MISSING_KEY);
    const requestPayload = buildRequest(model, prompt, system);
    const res = await fetchFn(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': API_VERSION },
      body: JSON.stringify(requestPayload),
    });
    const body: unknown = await res.json().catch(() => undefined);
    if (!res.ok) {
      const message = (body as { error?: { message?: string } } | undefined)?.error?.message;
      throw new Error(`Anthropic API ${res.status}: ${message ?? res.statusText}`);
    }
    if (body === undefined) throw new Error(`Anthropic API ${res.status}: invalid JSON response`);
    return { requestPayload, ...parseResponse(body as MessageResponse) };
  };
  return Object.assign(send, { preflight: () => (process.env.ANTHROPIC_API_KEY ? undefined : MISSING_KEY) });
}

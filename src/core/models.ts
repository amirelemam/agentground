// Known models: neutral id -> display name and the provider's API model id.
// Checked against the Anthropic, OpenAI and Gemini API docs on 2026-12-17.
// `agent.json` stores the neutral id; milestone 3 sends `apiId` to the provider.
// Left out on purpose: deprecated or shut-down models, dated snapshots, restricted
// programs (Anthropic Mythos, OpenAI cyber and domain models) and non-text models.

export type Provider = 'anthropic' | 'openai' | 'google';

export type ModelInfo = { id: string; name: string; provider: Provider; apiId: string };

export const PROVIDER_NAMES: Record<Provider, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
};

// [apiId, product name], newest first. Anthropic names get the "Claude " prefix below;
// OpenAI and Google names already start with GPT, o or Gemini. The UI groups by provider.
const LISTS: Record<Provider, [string, string][]> = {
  anthropic: [
    ['claude-fable-5-2', 'Fable 5.2'],
    ['claude-fable-5-1', 'Fable 5.1'],
    ['claude-fable-5', 'Fable 5'],
    ['claude-opus-5-5', 'Opus 5.5'],
    ['claude-opus-5', 'Opus 5'],
    ['claude-opus-4-8', 'Opus 4.8'],
    ['claude-opus-4-7', 'Opus 4.7'],
    ['claude-opus-4-6', 'Opus 4.6'],
    ['claude-opus-4-5', 'Opus 4.5'],
    ['claude-sonnet-5-5', 'Sonnet 5.5'],
    ['claude-sonnet-5', 'Sonnet 5'],
    ['claude-sonnet-4-6', 'Sonnet 4.6'],
    ['claude-haiku-5-5', 'Haiku 5.5'],
    ['claude-haiku-4-5', 'Haiku 4.5'],
  ],
  openai: [
    ['gpt-6.3-astra', 'GPT-6.3 Astra'],
    ['gpt-6.2-astra', 'GPT-6.2 Astra'],
    ['gpt-6-astra', 'GPT-6 Astra'],
    ['gpt-6.2-sol', 'GPT-6.2 Sol'],
    ['gpt-6.1-sol', 'GPT-6.1 Sol'],
    ['gpt-6-sol', 'GPT-6 Sol'],
    ['gpt-6.1-terra', 'GPT-6.1 Terra'],
    ['gpt-6-luna', 'GPT-6 Luna'],
    ['gpt-5.6-sol', 'GPT-5.6 Sol'],
    ['gpt-5.6-terra', 'GPT-5.6 Terra'],
    ['gpt-5.6-luna', 'GPT-5.6 Luna'],
    ['gpt-5.5', 'GPT-5.5'],
    ['gpt-5.5-pro', 'GPT-5.5 Pro'],
    ['gpt-5.4', 'GPT-5.4'],
    ['gpt-5.4-mini', 'GPT-5.4 mini'],
    ['gpt-5.4-nano', 'GPT-5.4 nano'],
    ['gpt-5.2', 'GPT-5.2'],
    ['gpt-5.2-pro', 'GPT-5.2 Pro'],
    ['gpt-5.1', 'GPT-5.1'],
    ['gpt-5.1-mini', 'GPT-5.1 mini'],
    ['gpt-5.1-codex', 'GPT-5.1 Codex'],
    ['gpt-5', 'GPT-5'],
    ['gpt-5-mini', 'GPT-5 mini'],
    ['gpt-5-nano', 'GPT-5 nano'],
    ['gpt-5-pro', 'GPT-5 Pro'],
    ['gpt-5-codex', 'GPT-5 Codex'],
    ['gpt-4.1', 'GPT-4.1'],
    ['gpt-4.1-mini', 'GPT-4.1 mini'],
    ['gpt-4.1-nano', 'GPT-4.1 nano'],
    ['o4-mini', 'o4-mini'],
    ['o3', 'o3'],
    ['o3-pro', 'o3-pro'],
    ['o3-mini', 'o3-mini'],
    ['o1', 'o1'],
    ['o1-pro', 'o1-pro'],
    ['gpt-4o', 'GPT-4o'],
    ['gpt-4o-mini', 'GPT-4o mini'],
    ['gpt-4-turbo', 'GPT-4 Turbo'],
    ['gpt-4', 'GPT-4'],
    ['gpt-3.5-turbo', 'GPT-3.5 Turbo'],
  ],
  google: [
    ['gemini-4-argon', 'Gemini 4 Argon'],
    ['gemini-3.8-flash', 'Gemini 3.8 Flash'],
    ['gemini-3.6-flash', 'Gemini 3.6 Flash'],
    ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite'],
    ['gemini-3.1-flash-lite', 'Gemini 3.1 Flash-Lite'],
    ['gemini-3.1-pro-preview', 'Gemini 3.1 Pro (preview)'],
    ['gemini-3-flash-preview', 'Gemini 3 Flash (preview)'],
    ['gemini-2.5-pro', 'Gemini 2.5 Pro'],
    ['gemini-2.5-flash', 'Gemini 2.5 Flash'],
    ['gemini-2.5-flash-lite', 'Gemini 2.5 Flash-Lite'],
    ['gemini-2.0-flash', 'Gemini 2.0 Flash'],
  ],
};

// Neutral id: provider + API id (Anthropic without the "claude-" prefix, dots as dashes),
// e.g. claude-sonnet-5-5 -> anthropic-sonnet-5-5, gpt-6.3-astra -> openai-gpt-6-3-astra.
const neutralId = (provider: Provider, apiId: string) =>
  `${provider}-${(provider === 'anthropic' ? apiId.replace(/^claude-/, '') : apiId).replace(/\./g, '-')}`;

export const MODELS: ModelInfo[] = (Object.keys(LISTS) as Provider[]).flatMap((provider) =>
  LISTS[provider].map(([apiId, name]) => ({
    id: neutralId(provider, apiId),
    name: provider === 'anthropic' ? `Claude ${name}` : name,
    provider,
    apiId,
  })),
);

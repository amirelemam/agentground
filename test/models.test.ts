import { describe, expect, it } from 'vitest';
import { MODELS, PROVIDER_NAMES } from '../src/core/models.js';

describe('MODELS', () => {
  it('has unique neutral ids and API ids', () => {
    expect(new Set(MODELS.map((m) => m.id)).size).toBe(MODELS.length);
    expect(new Set(MODELS.map((m) => m.apiId)).size).toBe(MODELS.length);
  });

  it('prefixes every id with its provider and names products, not providers', () => {
    for (const m of MODELS) {
      expect(m.id.startsWith(`${m.provider}-`)).toBe(true);
      expect(m.name.length).toBeGreaterThan(0);
      expect(m.name.startsWith(PROVIDER_NAMES[m.provider])).toBe(false);
    }
    expect(MODELS.filter((m) => m.provider === 'anthropic').every((m) => m.name.startsWith('Claude '))).toBe(true);
  });

  it('has unique display names', () => {
    expect(new Set(MODELS.map((m) => m.name)).size).toBe(MODELS.length);
  });

  it('covers all three providers', () => {
    expect(new Set(MODELS.map((m) => m.provider))).toEqual(new Set(['anthropic', 'openai', 'google']));
  });
});

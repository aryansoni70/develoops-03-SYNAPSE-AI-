import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { MockLanguageModelV4 } from 'ai/test';
import { languageModel, mapNebiusReasoning, NEBIUS_BASE_URL, type Role } from './model';

const AI_ENV_KEYS = ['AI_PROVIDER', 'AI_MODEL_AGENT', 'AI_MODEL_AGENT_FALLBACK', 'AI_MODEL_FAST', 'NEBIUS_API_KEY'];

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const key of AI_ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

/** A scripted factory that records its call and returns a MockLanguageModelV4. */
function factory() {
  const create = vi.fn(() => ({
    languageModel: vi.fn(() => new MockLanguageModelV4({ provider: 'nebius', modelId: 'mock-nebius' })),
  }));
  return { create };
}

type Injected = typeof createOpenAICompatible;

describe('languageModel - fake provider', () => {
  it('returns a MockLanguageModelV4 for every role without touching the network', () => {
    process.env.AI_PROVIDER = 'fake';
    for (const role of ['agent', 'agentFallback', 'fast'] as Role[]) {
      const model = languageModel(role);
      expect(model).toBeInstanceOf(MockLanguageModelV4);
      expect((model as MockLanguageModelV4).modelId).toBe(`mock-${role}`);
    }
  });
});

describe('languageModel - Nebius gateway', () => {
  it('uses createOpenAICompatible with name nebius, the Token Factory URL, schema output, usage and mapReasoning', () => {
    process.env.AI_PROVIDER = 'live';
    process.env.AI_MODEL_AGENT = 'nebius:deepseek-ai/DeepSeek-V4-Pro-0813';
    process.env.NEBIUS_API_KEY = 'nebius-test-key';

    const { create } = factory();
    const model = languageModel('agent', { createOpenAICompatible: create as unknown as Injected });

    expect(create).toHaveBeenCalledWith({
      name: 'nebius',
      baseURL: NEBIUS_BASE_URL,
      apiKey: 'nebius-test-key',
      supportsStructuredOutputs: true,
      includeUsage: true,
    });
    expect(model).toBeInstanceOf(MockLanguageModelV4);
    const provider = create.mock.results[0]!.value;
    expect(provider.languageModel).toHaveBeenCalledWith('deepseek-ai/DeepSeek-V4-Pro-0813', { mapReasoning: mapNebiusReasoning });
  });

  it('uses the override ref (fallback model) when given', () => {
    process.env.AI_PROVIDER = 'live';
    const { create } = factory();
    languageModel('agent', { createOpenAICompatible: create as unknown as Injected }, 'nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017');
    const provider = create.mock.results[0]!.value;
    expect(provider.languageModel).toHaveBeenCalledWith('deepseek-ai/DeepSeek-V4.1-Flash-1017', expect.anything());
  });

  it('maps reasoning to the efforts Nebius accepts (none/low/medium/high)', () => {
    const map = (reasoning: Parameters<typeof mapNebiusReasoning>[0]['reasoning']) => mapNebiusReasoning({ reasoning, warnings: [] });
    expect(map('none')).toBe('none');
    expect(map('minimal')).toBe('low');
    expect(map('low')).toBe('low');
    expect(map('medium')).toBe('medium');
    expect(map('high')).toBe('high');
    expect(map('xhigh')).toBe('high');
    expect(map('max')).toBe('high');
  });
});

describe('languageModel - errors', () => {
  it('throws when the role env var is missing', () => {
    process.env.AI_PROVIDER = 'live';
    expect(() => languageModel('agent')).toThrow(/Missing env var "AI_MODEL_AGENT"/);
  });

  it('throws on a bad model ref', () => {
    process.env.AI_PROVIDER = 'live';
    process.env.AI_MODEL_AGENT = 'anthropic:claude-3';
    expect(() => languageModel('agent')).toThrow(/Unknown gateway "anthropic"/);
  });
});

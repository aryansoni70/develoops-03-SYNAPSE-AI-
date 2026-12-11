import { describe, expect, it } from 'vitest';
import { assertRoleCapabilities, estimateCostUsd, modelSpec, parseModelRef } from './models';

const PRO = 'nebius:deepseek-ai/DeepSeek-V4-Pro-0813';
const FLASH = 'nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017';
const FAST = 'nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017-fast';

describe('estimateCostUsd', () => {
  it('prices a Nebius call from the registry', () => {
    expect(estimateCostUsd(FLASH, 1_000_000, 0)).toBeCloseTo(0.3);
    expect(estimateCostUsd(FLASH, 1000, 500)).toBeCloseTo(0.0009);
    expect(estimateCostUsd(PRO, 1_000_000, 1_000_000)).toBeCloseTo(5.28);
  });

  it('returns null for models without a list price', () => {
    expect(estimateCostUsd('nebius:unregistered/model', 1000, 1000)).toBeNull();
  });
});

describe('parseModelRef', () => {
  it('parses a nebius ref', () => {
    expect(parseModelRef(FLASH)).toEqual({ gateway: 'nebius', modelId: 'deepseek-ai/DeepSeek-V4.1-Flash-1017' });
  });

  it('allows a model id that itself contains a colon', () => {
    expect(parseModelRef('nebius:org/model:tag')).toEqual({ gateway: 'nebius', modelId: 'org/model:tag' });
  });

  it('rejects a ref with no gateway separator', () => {
    expect(() => parseModelRef('deepseek-ai/DeepSeek-V4-Pro-0813')).toThrow(/must be "gateway:modelId"/);
  });

  it('rejects an empty gateway', () => {
    expect(() => parseModelRef(':deepseek-ai/DeepSeek-V4-Pro-0813')).toThrow(/must be "gateway:modelId"/);
  });

  it('rejects an empty model id', () => {
    expect(() => parseModelRef('nebius:')).toThrow(/Missing model id/);
  });

  it('rejects gateways that are not wired (only Nebius is)', () => {
    expect(() => parseModelRef('openrouter:deepseek/deepseek-v4.1-flash')).toThrow(/Unknown gateway "openrouter"/);
    expect(() => parseModelRef('anthropic:claude-3')).toThrow(/"nebius"/);
  });
});

describe('model registry', () => {
  it('has the planner, fallback and fast models with prices', () => {
    expect(modelSpec(PRO)).toMatchObject({ inputs: ['text'], tools: true, json: true, price: { inPerM: 1.32, outPerM: 3.96 } });
    expect(modelSpec(FLASH)).toMatchObject({ tools: true, price: { inPerM: 0.3, outPerM: 1.2 } });
    expect(modelSpec(FAST)).toMatchObject({ tools: true, price: { inPerM: 0.6, outPerM: 2.4 } });
    expect(modelSpec('nebius:openai/gpt-oss-120b')).toMatchObject({ tools: true });
  });

  it('throws a clear message for an unknown model', () => {
    expect(() => modelSpec('nebius:google/gemini-3.8-flash')).toThrow(/not in the model capability registry/);
    expect(() => modelSpec('nebius:google/gemini-3.8-flash')).toThrow(/packages\/agent\/src\/models\.ts/);
  });
});

describe('assertRoleCapabilities', () => {
  const defaults = { AI_MODEL_AGENT: PRO, AI_MODEL_AGENT_FALLBACK: FLASH, AI_MODEL_FAST: FAST };

  it('passes for the default configuration', () => {
    expect(() => assertRoleCapabilities(defaults)).not.toThrow();
    expect(() => assertRoleCapabilities({ ...defaults, AI_MODEL_AGENT_FALLBACK: null })).not.toThrow();
  });

  it("fails when a role's model is not in the registry", () => {
    expect(() => assertRoleCapabilities({ ...defaults, AI_MODEL_AGENT: 'nebius:nope/model' })).toThrow(/not in the model capability registry/);
    expect(() => assertRoleCapabilities({ ...defaults, AI_MODEL_AGENT: 'nebius:nope/model' })).toThrow(/agent/);
  });
});

/**
 * languageModel(role) - builds the AI SDK LanguageModel for a role (ported from Aceraa
 * `packages/agent/src/model.ts`, Nebius-only).
 *
 * Reads the role's model ref from env ("gateway:modelId"), wires the reasoning-effort mapping
 * and returns a LanguageModel. When AI_PROVIDER=fake, returns a scripted MockLanguageModelV4
 * instead so tests and offline runs never touch the network.
 */

import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel, LanguageModelCallOptions, Warning } from 'ai';
import { parseModelRef, supportsSchemaOutput } from './models';

export type Role = 'agent' | 'agentFallback' | 'fast';

/** One reasoning-effort setting per role. */
export type Effort = 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';

/** Nebius Token Factory (formerly AI Studio), OpenAI-compatible. */
export const NEBIUS_BASE_URL = 'https://api.tokenfactory.nebius.com/v1';

export const ROLE_ENV_VAR: Record<Role, string> = {
  agent: 'AI_MODEL_AGENT',
  agentFallback: 'AI_MODEL_AGENT_FALLBACK',
  fast: 'AI_MODEL_FAST',
};

/** Default effort per role: the planner thinks hard, summaries and mapping stay quick. */
export const DEFAULT_EFFORT: Record<Role, Effort> = {
  agent: 'high',
  agentFallback: 'high',
  fast: 'low',
};

/**
 * Maps the SDK reasoning option to Nebius's `reasoning_effort`. Checked against DeepSeek V4.1
 * Flash on 2026-11-26 (Aceraa): "none" turns thinking off, and none/low/medium/high are
 * accepted. There is no "xhigh" tier, so it maps to "high".
 */
export function mapNebiusReasoning(options: { reasoning: LanguageModelCallOptions['reasoning']; warnings: Warning[] }): string | undefined {
  switch (options.reasoning) {
    case 'none':
      return 'none';
    case 'minimal':
    case 'low':
      return 'low';
    case 'medium':
      return 'medium';
    case 'high':
    case 'xhigh':
    case 'max':
      return 'high';
    default:
      return undefined;
  }
}

/** Ollama on this PC (OpenAI-compatible). Override with OLLAMA_BASE_URL. */
export const OLLAMA_BASE_URL = 'http://localhost:11434/v1';

/**
 * Local models answer slowly, so thinking stays off: Ollama accepts `reasoning_effort: "none"`
 * on its OpenAI-compatible endpoint. Set OLLAMA_THINK=1 to let the model think.
 */
export function mapOllamaReasoning(): string | undefined {
  return process.env.OLLAMA_THINK === '1' ? undefined : 'none';
}

/** Optional dependencies, injected in tests so no factory touches the network. */
export interface LanguageModelDeps {
  createOpenAICompatible?: typeof createOpenAICompatible;
}

/** The configured model ref for a role, or a clear error when it is missing. */
export function modelRefFor(role: Role): string {
  const envVar = ROLE_ENV_VAR[role];
  const ref = process.env[envVar];
  if (!ref) {
    throw new Error(`Missing env var "${envVar}" for role "${role}": set it to "gateway:modelId" (for example "nebius:deepseek-ai/DeepSeek-V4-Pro-0813")`);
  }
  return ref;
}

/**
 * Builds the LanguageModel for `role`. Reads `AI_PROVIDER`, the role's `AI_MODEL_*` env var
 * and `NEBIUS_API_KEY` directly from `process.env`.
 */
export function languageModel(role: Role, deps?: LanguageModelDeps, modelRefOverride?: string): LanguageModel {
  const aiProvider = process.env.AI_PROVIDER ?? 'live';

  if (aiProvider === 'fake') {
    return new MockLanguageModelV4({ provider: 'fake', modelId: `mock-${role}` });
  }

  const ref = modelRefOverride ?? modelRefFor(role);
  const { modelId } = parseModelRef(ref);

  if (parseModelRef(ref).gateway === 'ollama') {
    const ollama = (deps?.createOpenAICompatible ?? createOpenAICompatible)({
      name: 'ollama',
      baseURL: process.env.OLLAMA_BASE_URL || OLLAMA_BASE_URL,
      // Ollama ignores the key; the SDK wants a non-empty string.
      apiKey: 'ollama',
      supportsStructuredOutputs: false,
      includeUsage: true,
    });
    return ollama.languageModel(modelId, { mapReasoning: mapOllamaReasoning });
  }

  // gateway === 'nebius'
  const nebius = (deps?.createOpenAICompatible ?? createOpenAICompatible)({
    name: 'nebius',
    baseURL: NEBIUS_BASE_URL,
    apiKey: process.env.NEBIUS_API_KEY,
    supportsStructuredOutputs: supportsSchemaOutput(ref),
    // Nebius sends token usage on a stream only when asked (stream_options.include_usage);
    // without it every streamed turn records 0 tokens and $0 cost.
    includeUsage: true,
  });
  return nebius.languageModel(modelId, { mapReasoning: mapNebiusReasoning });
}

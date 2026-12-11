/**
 * Model capability registry (ported from Aceraa `packages/agent/src/models.ts`).
 *
 * Every role is configured as a "gateway:modelId" string (for example
 * `nebius:deepseek-ai/DeepSeek-V4-Pro-0813`). This registry records what each known model can
 * accept and its list price, so a misconfigured role fails before any model call is made.
 * Only the Nebius gateway is wired; the gateway list stays extensible.
 */

export type ModelInput = 'text' | 'image' | 'pdf';

export type Gateway = 'nebius' | 'ollama';

export const GATEWAYS: readonly Gateway[] = ['nebius', 'ollama'];

export interface ModelRef {
  gateway: Gateway;
  modelId: string;
}

export interface ModelSpec {
  ref: ModelRef;
  /** Inputs the model accepts natively. PDF is rare; most models get page images instead (§3.2). */
  inputs: ModelInput[];
  /** Whether the model supports tool calling. */
  tools: boolean;
  /**
   * Whether the gateway can force the model to return JSON matching a schema
   * (OpenAI-style `response_format: json_schema`). When false, the schema is only
   * described in the prompt.
   */
  json: boolean;
  /** Maximum output tokens. */
  maxOutput: number;
  latency: 'normal' | 'slow';
  /**
   * USD per 1M tokens. Only for gateways that do not report a cost per call (Nebius), so
   * agent_runs.cost_usd and the spend checks still see a number.
   */
  price?: { inPerM: number; outPerM: number };
}

const REGISTRY = new Map<string, ModelSpec>();

function register(spec: ModelSpec): void {
  const key = `${spec.ref.gateway}:${spec.ref.modelId}`;
  if (REGISTRY.has(key)) {
    throw new Error(`Duplicate model registration: ${key}`);
  }
  REGISTRY.set(key, spec);
}

const GATEWAY_HINT = `must be "gateway:modelId" with gateway ${GATEWAYS.map(g => `"${g}"`).join(' or ')}`;

/** Parsed "gateway:modelId". Throws on a bad gateway or a missing model id. */
export function parseModelRef(ref: string): ModelRef {
  const sep = ref.indexOf(':');
  if (sep === -1) {
    throw new Error(`Invalid model ref "${ref}": ${GATEWAY_HINT}`);
  }
  const gateway = ref.slice(0, sep);
  const modelId = ref.slice(sep + 1);
  if (!gateway) {
    throw new Error(`Invalid model ref "${ref}": ${GATEWAY_HINT}`);
  }
  if (!modelId) {
    throw new Error(`Missing model id in model ref "${ref}": must be "gateway:modelId"`);
  }
  if (!(GATEWAYS as readonly string[]).includes(gateway)) {
    throw new Error(`Unknown gateway "${gateway}" in model ref "${ref}": ${GATEWAY_HINT}`);
  }
  return { gateway: gateway as Gateway, modelId };
}

/**
 * Estimated USD cost of one call from the registry price. Null when the model has no price.
 */
export function estimateCostUsd(ref: string, tokensIn: number, tokensOut: number): number | null {
  const price = lookup(ref)?.price;
  if (!price) return null;
  return (tokensIn * price.inPerM + tokensOut * price.outPerM) / 1_000_000;
}

/**
 * Local models served by Ollama ("ollama:<tag>") are not listed one by one: any tag is accepted with
 * conservative capabilities (tool calling on, no forced JSON schema) and zero price (it runs on this PC).
 */
function lookup(ref: string): ModelSpec | undefined {
  const known = REGISTRY.get(ref);
  if (known) return known;
  const sep = ref.indexOf(':');
  if (sep > 0 && ref.slice(0, sep) === 'ollama' && ref.length > sep + 1) {
    return { ref: { gateway: 'ollama', modelId: ref.slice(sep + 1) }, inputs: ['text'], tools: true, json: false, maxOutput: 4096, latency: 'slow', price: { inPerM: 0, outPerM: 0 } };
  }
  return undefined;
}

/** Whether a model ref is registered with schema-constrained JSON output. Unknown models: false. */
export function supportsSchemaOutput(ref: string): boolean {
  return lookup(ref)?.json ?? false;
}

/** Look up a registered model by its "gateway:modelId" ref. Throws if unknown. */
export function modelSpec(ref: string): ModelSpec {
  const spec = lookup(ref);
  if (!spec) {
    throw new Error(
      `Model "${ref}" is not in the model capability registry. Register it in packages/agent/src/models.ts ` +
        '(inputs, tools, json, maxOutput, latency) before assigning it to a role.',
    );
  }
  return spec;
}

// --- Nebius Token Factory (OpenAI-compatible; prices from GET /v1/models, checked 2026-11-26) ---
// Nebius does not report a cost per call, so each model carries its list price.

/** $0.30 / $1.20. Text + image, tools, JSON schema. Fast (~1-3 s per short call): the agent fallback. */
register({
  ref: parseModelRef('nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017'),
  inputs: ['text', 'image'],
  tools: true,
  json: true,
  maxOutput: 32768,
  latency: 'normal',
  price: { inPerM: 0.3, outPerM: 1.2 },
});

/** $0.60 / $2.40. The same model on Nebius's faster serving tier. */
register({
  ref: parseModelRef('nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017-fast'),
  inputs: ['text', 'image'],
  tools: true,
  json: true,
  maxOutput: 32768,
  latency: 'normal',
  price: { inPerM: 0.6, outPerM: 2.4 },
});

/** $1.32 / $3.96. Larger DeepSeek for hard reasoning: the planner agent. Text only. */
register({
  ref: parseModelRef('nebius:deepseek-ai/DeepSeek-V4-Pro-0813'),
  inputs: ['text'],
  tools: true,
  json: true,
  maxOutput: 32768,
  latency: 'normal',
  price: { inPerM: 1.32, outPerM: 3.96 },
});

/** $0.15 / $0.60. Cheap text model on Nebius, an alternative fallback. */
register({
  ref: parseModelRef('nebius:openai/gpt-oss-120b'),
  inputs: ['text'],
  tools: true,
  json: true,
  maxOutput: 32768,
  latency: 'normal',
  price: { inPerM: 0.15, outPerM: 0.6 },
});

/**
 * The per-role model refs `assertRoleCapabilities` checks. A narrow structural type, so the
 * package does not depend on the app's env parsing.
 */
export interface RoleConfig {
  AI_MODEL_AGENT: string;
  AI_MODEL_AGENT_FALLBACK?: string | null;
  AI_MODEL_FAST: string;
}

/** Checks every configured role's model is known and supports tool calling where needed. */
export function assertRoleCapabilities(env: RoleConfig): void {
  const roles: Array<{ name: string; refs: string[]; needsTools: boolean }> = [
    { name: 'agent', refs: [env.AI_MODEL_AGENT, env.AI_MODEL_AGENT_FALLBACK].filter(Boolean) as string[], needsTools: true },
    { name: 'fast', refs: [env.AI_MODEL_FAST], needsTools: false },
  ];
  for (const role of roles) {
    for (const ref of role.refs) {
      const spec = lookup(ref);
      if (!spec) {
        throw new Error(
          `Model "${ref}" configured for role "${role.name}" is not in the model capability registry. ` +
            `Add it to packages/agent/src/models.ts (inputs, tools, json, maxOutput, latency, price) or point the role at a registered model.`,
        );
      }
      if (role.needsTools && !spec.tools) {
        throw new Error(`Role "${role.name}" needs tool calling but its model "${ref}" does not support tools.`);
      }
    }
  }
}

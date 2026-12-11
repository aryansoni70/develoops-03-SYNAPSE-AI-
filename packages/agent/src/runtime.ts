/**
 * The live provider stack for the app: AiSdkProvider (Nebius, rate limit, retries, cost) wrapped
 * as a LanguageModel per role. Server code uses this instead of building models itself, so every
 * call goes through the limiter shared by all requests in the process.
 */
import type { LanguageModel } from 'ai';
import { RateLimiter, latencyProfileFromEnv, realClock } from './limiter';
import { DEFAULT_EFFORT, languageModel, modelRefFor, type Role } from './model';
import { GATEWAYS, modelSpec } from './models';
import { AiSdkProvider } from './provider';
import { providerAsLanguageModel } from './provider-model';
import type { AiProvider, CompletionRequest } from './types';

/** Requests per minute per gateway from env (`AI_NEBIUS_REQUESTS_PER_MINUTE`), default 60. */
export function rateLimitsFromEnv(): Record<string, { requestsPerMinute: number }> {
  return Object.fromEntries(
    GATEWAYS.map(g => {
      const raw = Number(process.env[`AI_${g.toUpperCase()}_REQUESTS_PER_MINUTE`]);
      return [g, { requestsPerMinute: Number.isFinite(raw) && raw > 0 ? raw : 60 }];
    }),
  );
}

let shared: AiSdkProvider | null = null;

/** One provider (and limiter) per process. */
export function liveProvider(): AiSdkProvider {
  shared ??= new AiSdkProvider({
    // req.model is a "gateway:modelId" ref; the role only matters for the fake branch.
    resolveModel: (req: CompletionRequest) => languageModel('agent', undefined, req.model),
    modelSpec,
    limiter: new RateLimiter(rateLimitsFromEnv(), realClock),
    latencyProfile: latencyProfileFromEnv(),
  });
  return shared;
}

/** The LanguageModel for a role on a provider (live by default), with the role's effort. */
export function modelForRole(role: Role, opts: { provider?: AiProvider; agent?: string; modelRef?: string } = {}): { model: LanguageModel; modelRef: string } {
  const modelRef = opts.modelRef ?? modelRefFor(role);
  const provider = opts.provider ?? liveProvider();
  return {
    model: providerAsLanguageModel(provider, { agent: opts.agent ?? role, model: modelRef, effort: DEFAULT_EFFORT[role] === 'minimal' ? 'low' : DEFAULT_EFFORT[role] }),
    modelRef,
  };
}

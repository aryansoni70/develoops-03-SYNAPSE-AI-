// Entry point for @sto/agent (ported from Aceraa `@aceraa/agent`).
export { parseModelRef, modelSpec, supportsSchemaOutput, assertRoleCapabilities, estimateCostUsd, GATEWAYS, type Gateway, type ModelSpec, type ModelRef, type RoleConfig } from './models';
export * from './types';
export { languageModel, modelRefFor, mapNebiusReasoning, NEBIUS_BASE_URL, DEFAULT_EFFORT, ROLE_ENV_VAR, type Role, type Effort, type LanguageModelDeps } from './model';
export {
  type Clock,
  type LatencyProfile,
  type CallTimeouts,
  type GatewayError,
  type RateLimitOptions,
  type BackoffOptions,
  type ExecuteWithRateLimitOptions,
  realClock,
  timeoutsForProfile,
  latencyProfileFromEnv,
  gatewayStatus,
  isRateLimitError,
  retryAfterMs,
  TokenBucket,
  RateLimiter,
  executeWithRateLimit,
} from './limiter';
export { AiSdkProvider, callCostUsd, type AiSdkProviderDeps } from './provider';
export { providerAsLanguageModel, type ProviderAsLanguageModelOptions } from './provider-model';
export { FakeProvider, type FakeReply } from './fake';
export { liveProvider, modelForRole, rateLimitsFromEnv } from './runtime';
export {
  createPlannerAgent,
  tokenBudgetSpent,
  recommendationProposed,
  userInputRequested,
  isErrorOutput,
  PLANNER_DEFAULTS,
  USER_INPUT_TOOLS,
  type PlannerAgentOptions,
  type PlannerAgent,
} from './planner-agent';
export * from './stop-conditions';
export { buildToolSet, runAgentStream, readCost, type ToolExecution, type ToolExecutor, type AgentStep, type AgentTurnTotals, type AgentTurnHandlers, type AgentMessage } from './agent-turn';
export { streamToSse, UI_TOOL_EVENTS, type SseSink, type StreamToSseOptions, type AgentSseEvent } from './stream-to-sse';
export { runSmoke, type SmokeResult } from './smoke';
export { defineAgentTool, type AgentTool, type AgentToolDef, type AgentToolResult } from './tool';
export { goldenFixtureSchema, gradeTranscript, statedNumbers, ALWAYS_FORBIDDEN, type GoldenFixture, type Transcript, type TranscriptTurn, type TranscriptToolCall, type CheckResult } from './golden';
export { PROMPTS, type PromptVersion } from './prompts';
export * from './golden';

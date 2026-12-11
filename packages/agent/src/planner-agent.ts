/**
 * `createPlannerAgent()` - the planner's tool loop on AI SDK v7 `ToolLoopAgent` (ported from
 * Aceraa `createTutorAgent`).
 *
 * The loop stops at the step cap, a question handed back to the user (`clarification`,
 * `propose_import_mapping`), a plan card shown with text, the per-turn token budget, or one of
 * nao's stuck detectors. Pure: it touches no database.
 */
import { isStepCount, ToolLoopAgent, type LanguageModel, type StopCondition, type ToolSet } from 'ai';
import { stuckDetectors } from './stop-conditions';

export interface PlannerAgentOptions {
  model: LanguageModel;
  instructions: string;
  tools: ToolSet;
  /** Model calls per turn. Default 10. */
  maxSteps?: number;
  /** Input + output tokens per turn across all steps. Default 120 000. */
  tokenBudget?: number;
  /** Tool calls run at once within one step. Default 1: write tools must not race. */
  toolCallConcurrency?: number;
  /** Only these tools are offered to the model. Default: all. */
  activeTools?: string[];
  /** From this step on (0-based) no tools are offered, so the model must answer. Default 8. */
  toolFreeFromStep?: number;
  maxOutputTokens?: number;
}

export type PlannerAgent = ToolLoopAgent<never, ToolSet>;

export const PLANNER_DEFAULTS = { maxSteps: 10, tokenBudget: 120_000, toolCallConcurrency: 1, toolFreeFromStep: 8 } as const;

/** Tools whose successful call hands control back to the user (an import card only when it came with text). */
export const USER_INPUT_TOOLS = ['clarification', 'propose_import_mapping'] as const;

export function isErrorOutput(output: unknown): boolean {
  return typeof output === 'object' && output !== null && 'isError' in output && (output as { isError: unknown }).isError === true;
}

/**
 * Stops after a step in which `propose_plan` succeeded and the model also wrote visible text: the
 * card is on screen with its explanation, and the manager acts next. Without text the loop runs
 * on so the model can explain the card; a failed call goes back to the model to fix.
 */
export function recommendationProposed(): StopCondition<ToolSet> {
  return ({ steps }) => {
    const last = steps.at(-1);
    if (!last) return false;
    const ok = last.toolResults.some(r => r.toolName === 'propose_plan' && !isErrorOutput(r.output));
    return ok && last.text.trim().length > 0;
  };
}

/**
 * A clarification hands control back to the user at once (the question is its text). An import
 * mapping card does too, but only when the step also has text, like a plan card: a textless card
 * lets the model say in one line what it matched on the next step.
 */
export function userInputRequested(): StopCondition<ToolSet> {
  return ({ steps }) => {
    const last = steps.at(-1);
    if (!last) return false;
    const ok = (name: string) => last.toolResults.some(r => r.toolName === name && !isErrorOutput(r.output));
    return ok('clarification') || (ok('propose_import_mapping') && last.text.trim().length > 0);
  };
}

/** Stops once the steps so far have used `budget` tokens (input + output). */
export function tokenBudgetSpent(budget: number): StopCondition<ToolSet> {
  return ({ steps }) => {
    let used = 0;
    for (const step of steps) used += (step.usage.inputTokens ?? 0) + (step.usage.outputTokens ?? 0);
    return used >= budget;
  };
}

export function createPlannerAgent(opts: PlannerAgentOptions): PlannerAgent {
  return new ToolLoopAgent<never, ToolSet>({
    model: opts.model,
    instructions: opts.instructions,
    tools: opts.tools,
    stopWhen: [
      isStepCount(opts.maxSteps ?? PLANNER_DEFAULTS.maxSteps),
      recommendationProposed(),
      userInputRequested(),
      tokenBudgetSpent(opts.tokenBudget ?? PLANNER_DEFAULTS.tokenBudget),
      ...stuckDetectors,
    ],
    // Write tools (plan cards, brief updates) must not race.
    toolCallConcurrency: opts.toolCallConcurrency ?? PLANNER_DEFAULTS.toolCallConcurrency,
    prepareStep: ({ stepNumber }) => {
      if (stepNumber >= (opts.toolFreeFromStep ?? PLANNER_DEFAULTS.toolFreeFromStep)) return { activeTools: [] };
      return opts.activeTools ? { activeTools: opts.activeTools } : {};
    },
    // Retries and backoff live in the provider layer (AiSdkProvider); retrying here would repeat them.
    maxRetries: 0,
    ...(opts.maxOutputTokens !== undefined ? { maxOutputTokens: opts.maxOutputTokens } : {}),
  });
}

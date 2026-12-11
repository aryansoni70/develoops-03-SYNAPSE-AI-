/**
 * Glue between the planner agent and the chat orchestrator, so `apps/web` never imports the AI
 * SDK directly (ported from Aceraa `tutor-turn.ts`).
 *
 * - `buildToolSet()` wraps our tool specs and a single executor as AI SDK tools. An `isError`
 *   result goes back to the model as `error-text`.
 * - `runAgentStream()` runs one turn, forwards text and reasoning, and returns totals plus one
 *   summary per step (for `agent_runs.steps`).
 */
import { jsonSchema, tool, type JSONSchema7, type ModelMessage, type ToolSet } from 'ai';
import type { PlannerAgent } from './planner-agent';
import type { ToolSpec } from './types';

export interface ToolExecution {
  content: string;
  isError: boolean;
}

export type ToolExecutor = (name: string, input: unknown) => Promise<ToolExecution>;

export function buildToolSet(specs: ToolSpec[], execute: ToolExecutor): ToolSet {
  const set: ToolSet = {};
  for (const spec of specs) {
    set[spec.name] = tool({
      description: spec.description,
      inputSchema: jsonSchema<unknown>(spec.inputSchema as JSONSchema7),
      execute: (input: unknown): Promise<ToolExecution> => execute(spec.name, input),
      toModelOutput: ({ output }: { output: ToolExecution }) =>
        output.isError ? { type: 'error-text' as const, value: output.content } : { type: 'text' as const, value: output.content },
    });
  }
  return set;
}

export interface AgentStep {
  index: number;
  toolCalls: string[];
  /** Each call's input as JSON, cut to 500 characters (plan §6.8: steps record tool inputs). */
  toolInputs: string[];
  tokensIn: number;
  tokensOut: number;
  finishReason: string;
}

export interface AgentTurnTotals {
  steps: AgentStep[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
}

export interface AgentTurnHandlers {
  /** A text delta from the model. */
  onText(text: string): void;
  /** A reasoning ("thinking") delta, shown as the collapsible Thought row. */
  onReasoning?(text: string): void;
  /** A new model step starts (index 0 is the first). */
  onStepStart?(index: number): void;
  /** A model step finished; `costUsd` is that step's cost when the gateway reports one. */
  onStepEnd?(step: AgentStep, costUsd: number | null): void;
}

/** Simple chat history: our messages are always plain strings by the time they reach the agent. */
export interface AgentMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Streams one turn. Throws the model's error (the caller decides between
 * `stopped` and `error` by checking its abort signal). Returns the totals
 * collected so far when the stream ends, including after an abort.
 */
export async function runAgentStream(
  agent: PlannerAgent,
  input: { messages: AgentMessage[]; abortSignal: AbortSignal },
  handlers: AgentTurnHandlers,
): Promise<AgentTurnTotals> {
  const totals: AgentTurnTotals = { steps: [], tokensIn: 0, tokensOut: 0, costUsd: null };
  const messages: ModelMessage[] = input.messages.map((m) => ({ role: m.role, content: m.content }));
  const result = await agent.stream({ messages, abortSignal: input.abortSignal });
  let calls: string[] = [];
  let inputs: string[] = [];

  for await (const part of result.fullStream) {
    switch (part.type) {
      case 'start-step':
        calls = [];
        inputs = [];
        handlers.onStepStart?.(totals.steps.length);
        break;
      case 'text-delta':
        handlers.onText(part.text);
        break;
      case 'reasoning-delta':
        if (part.text) handlers.onReasoning?.(part.text);
        break;
      case 'tool-call':
        calls.push(part.toolName);
        inputs.push(JSON.stringify(part.input ?? null).slice(0, 500));
        break;
      case 'finish-step': {
        const tokensIn = part.usage.inputTokens ?? 0;
        const tokensOut = part.usage.outputTokens ?? 0;
        totals.tokensIn += tokensIn;
        totals.tokensOut += tokensOut;
        const cost = readCost(part.providerMetadata);
        if (cost !== null) totals.costUsd = (totals.costUsd ?? 0) + cost;
        const step: AgentStep = { index: totals.steps.length, toolCalls: calls, toolInputs: inputs, tokensIn, tokensOut, finishReason: part.finishReason };
        totals.steps.push(step);
        handlers.onStepEnd?.(step, cost);
        break;
      }
      case 'error':
        throw part.error;
      default:
        break;
    }
  }
  return totals;
}

export function readCost(meta: unknown): number | null {
  if (!meta || typeof meta !== 'object') return null;
  const sto = (meta as Record<string, unknown>)['sto'];
  if (!sto || typeof sto !== 'object') return null;
  const cost = (sto as Record<string, unknown>)['costUsd'];
  return typeof cost === 'number' ? cost : null;
}

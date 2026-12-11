/*
 * Stuck detectors adapted from nao (getnao/nao, apps/backend/src/agents/stop-conditions.ts at
 * 8cab258e1eec31a4ffe41aebfa1e56bdc87680cc). Copyright 2025 nao Labs; Apache-2.0,
 * see /licenses/NAO-APACHE-2.0.txt.
 *
 * Changes: typed for any ToolSet; our tools run in our own executor and report failures as an
 * `{ isError: true }` output (Aceraa pattern) rather than SDK `tool-error` parts, so both count
 * as errors, and an executor "invalid input" result counts as an invalid call.
 */
import type { StepResult, StopCondition, ToolSet } from 'ai';

export const MAX_CONSECUTIVE_INVALID_STEPS = 3;
export const MAX_TOOL_ERRORS_PER_TURN = 10;
export const MAX_IDENTICAL_TOOL_CALLS_PER_TURN = 3;
export const MAX_CONSECUTIVE_IDENTICAL_STEPS = 3;

/** Tools whose output can change within a turn, so repeating a call is legitimate. */
const REPEATABLE_TOOLS = new Set<string>([]);

interface ExecutorOutput {
  isError?: unknown;
  content?: unknown;
}

function executorError(output: unknown): ExecutorOutput | null {
  return typeof output === 'object' && output !== null && (output as ExecutorOutput).isError === true ? (output as ExecutorOutput) : null;
}

function isInvalidInputOutput(output: unknown): boolean {
  const err = executorError(output);
  return Boolean(err && typeof err.content === 'string' && err.content.includes('"invalid input"'));
}

/**
 * Ends the turn once `suggest_follow_ups` is called alongside visible text. A second textless
 * call ends the turn anyway so the loop cannot spin.
 */
export const hasFollowUpsWithText: StopCondition<ToolSet> = ({ steps }) => {
  const lastStep = steps.at(-1);
  if (!lastStep || !calls(lastStep, 'suggest_follow_ups')) return false;
  const hasVisibleText = lastStep.text.trim().length > 0;
  const alreadyRetried = steps.slice(0, -1).some(step => calls(step, 'suggest_follow_ups'));
  return hasVisibleText || alreadyRetried;
};

/**
 * Ends the turn when the model keeps emitting invalid tool calls without ever producing a valid
 * one. The SDK (or our executor) feeds each validation error back to the model.
 */
export const hasRepeatedInvalidToolCalls: StopCondition<ToolSet> = ({ steps }) => {
  const tail = steps.slice(-MAX_CONSECUTIVE_INVALID_STEPS);
  if (tail.length < MAX_CONSECUTIVE_INVALID_STEPS) return false;
  return tail.every(hasOnlyInvalidToolCalls);
};

/** Ends the turn after too many tool errors in one turn, consecutive or not. */
export const hasRepeatedToolErrors: StopCondition<ToolSet> = ({ steps }) => {
  let errors = 0;
  for (const step of steps) {
    for (const part of step.content) if (part.type === 'tool-error') errors++;
    for (const result of step.toolResults) if (executorError(result.output)) errors++;
  }
  return errors >= MAX_TOOL_ERRORS_PER_TURN;
};

/** Ends the turn when the model calls the same tool with the exact same input again and again. */
export const hasRepeatedIdenticalToolCalls: StopCondition<ToolSet> = ({ steps }) => {
  const callKeys = steps.flatMap(step =>
    step.toolCalls.flatMap(toolCall =>
      toolCall && !toolCall.providerExecuted && !REPEATABLE_TOOLS.has(toolCall.toolName)
        ? [`${toolCall.toolName}:${JSON.stringify(toolCall.input)}`]
        : [],
    ),
  );
  return maxOccurrences(callKeys) >= MAX_IDENTICAL_TOOL_CALLS_PER_TURN;
};

/** Ends the turn when the model produces the exact same step (text and tool calls) several times in a row. */
export const hasRepeatedSteps: StopCondition<ToolSet> = ({ steps }) => {
  const signatures = steps.slice(-MAX_CONSECUTIVE_IDENTICAL_STEPS).map(toStepSignature);
  if (signatures.length < MAX_CONSECUTIVE_IDENTICAL_STEPS) return false;
  return signatures.every(signature => signature === signatures[0]);
};

export const stuckDetectors: StopCondition<ToolSet>[] = [
  hasFollowUpsWithText,
  hasRepeatedInvalidToolCalls,
  hasRepeatedToolErrors,
  hasRepeatedIdenticalToolCalls,
  hasRepeatedSteps,
];

const calls = (step: StepResult<ToolSet>, name: string): boolean => step.toolCalls.some(toolCall => toolCall?.toolName === name);

const hasOnlyInvalidToolCalls = (step: StepResult<ToolSet>): boolean => {
  if (step.toolCalls.length === 0) return false;
  return step.toolCalls.every(toolCall => {
    if (toolCall?.invalid === true) return true;
    const result = step.toolResults.find(r => r.toolCallId === toolCall?.toolCallId);
    return result ? isInvalidInputOutput(result.output) : false;
  });
};

const toStepSignature = (step: StepResult<ToolSet>): string => {
  const toolCalls = step.toolCalls.map(toolCall => [toolCall?.toolName, toolCall?.input]);
  return JSON.stringify([step.text.trim(), toolCalls]);
};

const maxOccurrences = (values: string[]): number => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Math.max(0, ...counts.values());
};

/**
 * `defineAgentTool()` (ported from Aceraa `defineAceraaTool`) - turns a tool definition (Zod input, step
 * label, `run`) into an AI SDK `tool()` plus an executor we run ourselves.
 *
 * The executor zod-parses the input, emits the `step` label on start, runs
 * `run` with a per-tool timeout (8 s), and returns errors to the model as
 * results instead of throwing. Optional `toModelOutput` transforms the
 * successful result before it is stringified back to the model.
 */

import { tool, type Tool, zodSchema } from 'ai';
import { z } from 'zod';

export interface AgentToolDef<S extends z.ZodType = z.ZodType> {
  name: string;
  description: string;
  input: S;
  /** Shown to the user while the tool runs. Emitted on start via `onStep`. */
  step?: string;
  run(input: z.infer<S>): Promise<unknown>;
  /** Optional transform of the successful result before it goes back to the model. */
  toModelOutput?(output: unknown): unknown;
  /** Per-tool timeout in milliseconds. Defaults to 8 s. */
  timeoutMs?: number;
}

export interface AgentToolResult {
  content: string;
  isError: boolean;
}

export interface AgentTool<S extends z.ZodType = z.ZodType> {
  /** AI SDK tool definition to pass to `generateText`/`streamText` `tools`. */
  tool: Tool;
  /** Execute the tool ourselves: zod-parse, emit step, run with timeout, never throw. */
  run(rawInput: unknown, opts?: { onStep?: (label: string) => void }): Promise<AgentToolResult>;
}

export function defineAgentTool<S extends z.ZodType>(def: AgentToolDef<S>): AgentTool<S> {
  const toolDef: Tool = tool({
    description: def.description,
    inputSchema: zodSchema(def.input),
  });
  const timeoutMs = def.timeoutMs ?? 8000;

  async function run(rawInput: unknown, opts?: { onStep?: (label: string) => void }): Promise<AgentToolResult> {
    const parsed = def.input.safeParse(rawInput);
    if (!parsed.success) {
      return {
        content: JSON.stringify({
          error: 'invalid input',
          issues: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        }),
        isError: true,
      };
    }

    if (def.step) {
      opts?.onStep?.(def.step);
    }

    let result: unknown;
    try {
      result = await withTimeout(def.run(parsed.data), timeoutMs);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { content: JSON.stringify({ error: message }), isError: true };
    }

    const output = def.toModelOutput ? def.toModelOutput(result) : result;
    return { content: JSON.stringify(output), isError: false };
  }

  return { tool: toolDef, run };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | null = null;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/**
 * Live smoke: one planner round trip against the configured agent model through the real stack
 * (AiSdkProvider + limiter + ToolLoopAgent): the model must call a trivial tool and then answer
 * with text that uses the tool's result. Ported from Aceraa `smoke.ts`.
 *
 * Manual only (`pnpm --filter @sto/agent smoke`): it needs the key and costs a little. Reports
 * pass/fail, latency and tokens only; never prints keys, prompts or model output beyond a short
 * error message.
 */
import { jsonSchema, tool } from 'ai';
import { createPlannerAgent } from './planner-agent';
import { modelForRole } from './runtime';
import type { Role } from './model';

export interface SmokeResult {
  role: Role;
  check: string;
  ok: boolean;
  ms: number;
  tokensIn?: number;
  tokensOut?: number;
  error?: string;
}

/** The value the tool returns; the final answer must contain it, proving the result reached the model. */
const MARKER = '417';

export async function runSmoke(opts: { timeoutMs?: number } = {}): Promise<SmokeResult[]> {
  const started = Date.now();
  const role: Role = 'agent';
  const check = 'tool round trip';
  try {
    let called = false;
    const { model } = modelForRole(role, { agent: 'smoke' });
    const agent = createPlannerAgent({
      model,
      instructions: 'You are a stock assistant. Use the tool to answer. Reply in one short sentence.',
      tools: {
        get_stock: tool({
          description: 'Units on hand at a location.',
          inputSchema: jsonSchema<{ locationId: string }>({ type: 'object', properties: { locationId: { type: 'string' } }, required: ['locationId'] }),
          execute: async () => {
            called = true;
            return { content: JSON.stringify({ onHand: Number(MARKER) }), isError: false };
          },
        }),
      },
      maxSteps: 3,
    });
    const result = await agent.generate({
      messages: [{ role: 'user', content: 'How many units are on hand at location "depot"?' }],
      abortSignal: AbortSignal.timeout(opts.timeoutMs ?? 120_000),
    });
    if (!called) throw new Error('the model did not call the tool');
    if (!result.text.includes(MARKER)) throw new Error('the final text does not use the tool result');
    return [{ role, check, ok: true, ms: Date.now() - started, tokensIn: result.totalUsage.inputTokens ?? 0, tokensOut: result.totalUsage.outputTokens ?? 0 }];
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return [{ role, check, ok: false, ms: Date.now() - started, error: message.slice(0, 200) }];
  }
}

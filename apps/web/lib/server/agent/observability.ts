/**
 * Agent run records (ported from Aceraa observability.ts + lib/ai agentRecorder): one `agent_runs`
 * row per turn, with its `agent_run_events` timeline written by `TurnTrace`.
 */
import "server-only";
import { agentRunEvents, agentRuns, asc, conversations, desc, employees, eq, inArray, messages, type DbOrTx } from "@sto/db";

export interface AgentRunRecord {
  agent: string;
  trigger: string;
  promptVersion: string | null;
  model: string | null;
  status: "ok" | "error" | "stopped";
  durationMs: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  steps: unknown[];
  output: Record<string, unknown>;
  conversationId: string | null;
  messageId: string | null;
  employeeId: string | null;
}

/** Writes the run row. Never throws: a failed write is logged and returns null. */
export async function recordAgentRun(db: DbOrTx, run: AgentRunRecord): Promise<string | null> {
  try {
    const [row] = await db
      .insert(agentRuns)
      .values({ ...run, costUsd: run.costUsd === null ? null : String(run.costUsd) })
      .returning({ id: agentRuns.id });
    return row?.id ?? null;
  } catch (err) {
    console.warn("observability degraded: agent run was not saved", err instanceof Error ? err.message : err);
    return null;
  }
}

export const OBSERVED_RUNS_LIMIT = 50;

/** Recent runs with their timelines, newest first (for /runs and tests). */
export async function listRuns(db: DbOrTx, opts: { conversationId?: string; limit?: number } = {}) {
  const runs = await db
    .select()
    .from(agentRuns)
    .where(opts.conversationId ? eq(agentRuns.conversationId, opts.conversationId) : undefined)
    .orderBy(desc(agentRuns.createdAt))
    .limit(Math.min(opts.limit ?? OBSERVED_RUNS_LIMIT, OBSERVED_RUNS_LIMIT));
  if (!runs.length) return [];
  const events = await db.select().from(agentRunEvents).where(inArray(agentRunEvents.runId, runs.map(r => r.id))).orderBy(asc(agentRunEvents.runId), asc(agentRunEvents.seq));
  return runs.map(run => ({
    ...run,
    costUsd: run.costUsd === null ? null : Number(run.costUsd),
    createdAt: run.createdAt.toISOString(),
    events: events.filter(e => e.runId === run.id).map(e => ({ ...e, costUsd: e.costUsd === null ? null : Number(e.costUsd) })),
  }));
}

export type RunWithContext = Awaited<ReturnType<typeof listRuns>>[number] & {
  conversationTitle: string | null;
  employeeName: string | null;
  feedback: "up" | "down" | null;
};

/** Runs plus the chat title, who triggered them and the thumb left on the reply (for /runs). */
export async function listRunsWithContext(db: DbOrTx, opts: { limit?: number; trigger?: string; status?: string } = {}): Promise<RunWithContext[]> {
  const base = await listRuns(db, { limit: OBSERVED_RUNS_LIMIT });
  const runs = base.filter(r => (!opts.trigger || r.trigger === opts.trigger) && (!opts.status || r.status === opts.status)).slice(0, opts.limit ?? OBSERVED_RUNS_LIMIT);
  if (!runs.length) return [];
  const convIds = [...new Set(runs.flatMap(r => (r.conversationId ? [r.conversationId] : [])))];
  const msgIds = [...new Set(runs.flatMap(r => (r.messageId ? [r.messageId] : [])))];
  const empIds = [...new Set(runs.flatMap(r => (r.employeeId ? [r.employeeId] : [])))];
  const [convs, msgs, emps] = await Promise.all([
    convIds.length ? db.select({ id: conversations.id, title: conversations.title }).from(conversations).where(inArray(conversations.id, convIds)) : [],
    msgIds.length ? db.select({ id: messages.id, parts: messages.parts }).from(messages).where(inArray(messages.id, msgIds)) : [],
    empIds.length ? db.select({ id: employees.id, name: employees.name }).from(employees).where(inArray(employees.id, empIds)) : [],
  ]);
  const feedbackOf = (messageId: string | null): "up" | "down" | null => {
    const parts = (msgs.find(m => m.id === messageId)?.parts ?? []) as Array<{ type?: string; value?: string }>;
    const f = parts.find(p => p.type === "feedback");
    return f?.value === "up" || f?.value === "down" ? f.value : null;
  };
  return runs.map(r => ({
    ...r,
    conversationTitle: convs.find(c => c.id === r.conversationId)?.title ?? null,
    employeeName: emps.find(e => e.id === r.employeeId)?.name ?? null,
    feedback: feedbackOf(r.messageId),
  }));
}

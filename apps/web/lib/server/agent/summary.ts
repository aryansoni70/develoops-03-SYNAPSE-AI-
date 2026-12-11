/**
 * Conversation summary (ported from Aceraa summary.ts).
 *
 * The planner sees the last 40 messages verbatim. Older turns are folded into a short summary
 * written by the fast model, refreshed only after 10 more messages slide out of the window. If
 * the model fails, a rule fallback keeps the gist by truncation. The summary is context, never
 * evidence: the planner still reads numbers from tools.
 */
import "server-only";
import { PROMPTS, type AiProvider } from "@sto/agent";
import { conversations, eq, type DbOrTx } from "@sto/db";
import { recordAgentRun } from "./observability";

export const HISTORY_WINDOW = 40;
/** Re-summarise only when this many more messages have left the window. */
export const REFRESH_EVERY = 10;
/** About 500 tokens. */
export const MAX_CHARS = 2000;

export interface SummaryMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface SummaryDeps {
  db: DbOrTx;
  provider: AiProvider;
  /** The fast model's ref, or null to skip the model and use the rule summary. */
  fastModel: string | null;
  employeeId: string | null;
}

/** The summary to show this turn, refreshed when enough messages have left the window. */
export async function conversationSummary(
  deps: SummaryDeps,
  conversation: { id: string; summary: string | null; summaryThrough: number },
  /** Earlier messages of the conversation, oldest first (this turn's pair excluded). */
  history: SummaryMessage[],
  signal?: AbortSignal,
): Promise<string | null> {
  const older = history.length - HISTORY_WINDOW;
  if (older <= 0) return conversation.summary;
  if (conversation.summary && older - conversation.summaryThrough < REFRESH_EVERY) return conversation.summary;

  const transcript = history
    .slice(0, older)
    .filter(m => (m.role === "user" || m.role === "assistant") && m.content.trim())
    .map(m => `${m.role === "user" ? "Manager" : "Planner"}: ${m.content.replace(/\s+/g, " ").slice(0, 600)}`)
    .join("\n");
  const summary = (await modelSummary(deps, conversation, transcript, signal)) ?? ruleSummary(transcript);
  await deps.db.update(conversations).set({ summary, summaryThrough: older }).where(eq(conversations.id, conversation.id));
  return summary;
}

async function modelSummary(deps: SummaryDeps, conversation: { id: string; summary: string | null }, transcript: string, signal?: AbortSignal): Promise<string | null> {
  if (!deps.fastModel) return null;
  const started = Date.now();
  const previous = conversation.summary ? `Earlier summary:\n${conversation.summary}\n\n` : "";
  try {
    const result = await deps.provider.complete({
      agent: "summary",
      model: deps.fastModel,
      system: PROMPTS.summary.system,
      messages: [{ role: "user", content: `${previous}Transcript:\n${transcript.slice(-24_000)}` }],
      maxTokens: 700,
      effort: "low",
      signal,
    });
    const text = result.content.map(b => (b.type === "text" ? b.text : "")).join("").trim();
    await recordAgentRun(deps.db, {
      agent: "summary",
      trigger: "chat",
      promptVersion: PROMPTS.summary.version,
      model: deps.fastModel,
      status: text ? "ok" : "error",
      durationMs: Date.now() - started,
      tokensIn: result.usage.tokensIn,
      tokensOut: result.usage.tokensOut,
      costUsd: result.costUsd,
      steps: [],
      output: { chars: text.length },
      conversationId: conversation.id,
      messageId: null,
      employeeId: deps.employeeId,
    });
    return text ? text.slice(0, MAX_CHARS) : null;
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn("summary failed; using the rule fallback", { conversationId: conversation.id });
    return null;
  }
}

/** Rule fallback: the start and the end of the older transcript, within the size cap. */
export function ruleSummary(transcript: string): string {
  if (transcript.length <= MAX_CHARS) return transcript;
  const half = Math.floor((MAX_CHARS - 20) / 2);
  return `${transcript.slice(0, half)}\n[…]\n${transcript.slice(-half)}`;
}

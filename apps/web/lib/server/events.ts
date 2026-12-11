import "server-only";
import { after } from "next/server";
import type { AiProvider } from "@sto/agent";
import { conversations, disruptions, eq, getDb, inArray, recommendations, type Db } from "@sto/db";
import { conflict, notFound } from "@/lib/http";
import { createConversation, failStaleStreams, getVisibleConversation, hasStreamingReply, SYSTEM_EMPLOYEE_ID, type ConversationRow } from "./agent/repository";
import { runPlannerTurn, type TurnTrigger } from "./agent/run-turn";
import type { SessionEmployee } from "./session";
import { onTaskBlocked, type TaskRow } from "./tasks";
import { onDataChanged } from "./writes";

/**
 * Event-triggered agent runs (docs/05 "Triggers"): `disruption.recorded`, `data.changed`,
 * `task.blocked` and `replay`. Each one adds a `[event]` system message to a conversation and runs
 * the same planner turn as chat, with no employee (employee = system). The run is scheduled with
 * `after()` so the request that caused it returns first.
 */

export type EventTrigger = Exclude<TurnTrigger, "chat">;

/** One `data.changed` run per conversation per this long, so a burst of edits starts one run. */
export const DATA_CHANGED_DEBOUNCE_MS = 20_000;

/** Writes made by the approval flow itself: they stale sibling drafts but must not start a run. */
const QUIET_REASONS = [/^disruption recorded/, /^recommendation\./, /^task\./];

interface EventGlobals {
  stoLastDataRun?: Map<string, number>;
  stoEventScheduler?: (job: () => Promise<void>) => void;
}
const globals = globalThis as unknown as EventGlobals;
const lastDataRun = (globals.stoLastDataRun ??= new Map<string, number>());

/** Runs a job after the response. Outside a request (scripts, tests) it just runs in the background. */
function defaultScheduler(job: () => Promise<void>): void {
  try {
    after(job);
  } catch {
    void job();
  }
}
/** Tests swap the scheduler to await the run. */
export function setEventScheduler(scheduler: ((job: () => Promise<void>) => void) | null): void {
  globals.stoEventScheduler = scheduler ?? undefined;
}
function schedule(job: () => Promise<void>): void {
  (globals.stoEventScheduler ?? defaultScheduler)(job);
}

export interface EventRunOptions {
  db?: Db;
  provider?: AiProvider;
}

export type EventRunResult = { started: true } | { started: false; reason: "busy" | "no-conversation" };

/** Add the event to the conversation and run the planner on it. Never throws: failures are logged. */
export async function runEventTurn(conversationId: string, trigger: EventTrigger, text: string, options: EventRunOptions = {}): Promise<EventRunResult> {
  const db = options.db ?? (await getDb());
  const [conversation] = await db.select().from(conversations).where(eq(conversations.id, conversationId));
  if (!conversation) return { started: false, reason: "no-conversation" };
  await failStaleStreams(db, conversation.id);
  if (await hasStreamingReply(db, conversation.id)) return { started: false, reason: "busy" };
  try {
    await runPlannerTurn({ conversation, employee: null, content: `[event] ${text}`, trigger, emit: () => undefined, signal: new AbortController().signal, db, provider: options.provider });
    return { started: true };
  } catch (error) {
    console.error(`${trigger} run failed`, error instanceof Error ? error.message : error);
    return { started: true };
  }
}

/** The shared conversation for a disruption: created on first use and remembered on the disruption. */
export async function conversationForDisruption(disruptionId: string, actorId: string | null, db?: Db): Promise<ConversationRow> {
  const database = db ?? (await getDb());
  const [disruption] = await database.select().from(disruptions).where(eq(disruptions.id, disruptionId));
  if (!disruption) throw notFound("No such disruption.");
  if (disruption.conversationId) {
    const [existing] = await database.select().from(conversations).where(eq(conversations.id, disruption.conversationId));
    if (existing) return existing;
  }
  const created = await createConversation(database, actorId ?? SYSTEM_EMPLOYEE_ID, { title: disruption.title, disruptionId });
  await database.update(disruptions).set({ conversationId: created.id }).where(eq(disruptions.id, disruptionId));
  return created;
}

/** `disruption.recorded`: open its conversation now (the UI links to it) and analyse in the background. */
export async function afterDisruptionRecorded(disruptionId: string, actorId: string, options: EventRunOptions = {}): Promise<string | null> {
  try {
    const db = options.db ?? (await getDb());
    const conversation = await conversationForDisruption(disruptionId, actorId, db);
    const [disruption] = await db.select().from(disruptions).where(eq(disruptions.id, disruptionId));
    const text = `${disruption!.title} was recorded. Analyse the impact and propose plans.`;
    schedule(async () => void (await runEventTurn(conversation.id, "disruption.recorded", text, { ...options, db })));
    return conversation.id;
  } catch (error) {
    console.error("disruption.recorded trigger failed", error instanceof Error ? error.message : error);
    return null;
  }
}

/**
 * `data.changed`: only when the write made open draft cards stale. The run goes to the conversation
 * each stale card lives in, once per DATA_CHANGED_DEBOUNCE_MS.
 */
export async function afterDataChanged(info: { reason: string; staleRecommendations: string[] }, options: EventRunOptions & { now?: number } = {}): Promise<string[]> {
  if (!info.staleRecommendations.length || QUIET_REASONS.some(r => r.test(info.reason))) return [];
  const db = options.db ?? (await getDb());
  const cards = await db
    .select({ id: recommendations.id, title: recommendations.title, conversationId: recommendations.conversationId })
    .from(recommendations)
    .where(inArray(recommendations.id, info.staleRecommendations));
  const byConversation = new Map<string, { id: string; title: string }[]>();
  for (const c of cards) if (c.conversationId) byConversation.set(c.conversationId, [...(byConversation.get(c.conversationId) ?? []), { id: c.id, title: c.title }]);
  const now = options.now ?? Date.now();
  const started: string[] = [];
  for (const [conversationId, stale] of byConversation) {
    if (now - (lastDataRun.get(conversationId) ?? 0) < DATA_CHANGED_DEBOUNCE_MS) continue;
    lastDataRun.set(conversationId, now);
    const list = stale.map(c => `"${c.title}" (${c.id})`).join(", ");
    const text = `Data changed (${info.reason}). Previous cards are stale: ${list}. Re-check on current data and propose again if needed, using previousRecommendationId to replace a stale card.`;
    started.push(conversationId);
    schedule(async () => void (await runEventTurn(conversationId, "data.changed", text, { ...options, db })));
  }
  return started;
}

/** `task.blocked`: the plan's conversation (or its disruption's) is asked for an alternative. */
export async function afterTaskBlocked(info: { task: Pick<TaskRow, "id" | "recommendationId">; by: Pick<SessionEmployee, "name">; reason: string }, options: EventRunOptions = {}): Promise<string | null> {
  const db = options.db ?? (await getDb());
  if (!info.task.recommendationId) return null;
  const [rec] = await db.select().from(recommendations).where(eq(recommendations.id, info.task.recommendationId));
  if (!rec) return null;
  const conversationId = rec.conversationId ?? (rec.disruptionId ? (await conversationForDisruption(rec.disruptionId, null, db)).id : null);
  if (!conversationId) return null;
  const text = `Task ${info.task.id} blocked by ${info.by.name}: "${info.reason}". Propose an alternative.`;
  schedule(async () => void (await runEventTurn(conversationId, "task.blocked", text, { ...options, db })));
  return conversationId;
}

/**
 * `replay` (the brief's Replay button): re-run the analysis on current data in the chat that is open,
 * else the disruption's conversation, else a new chat for the person who asked.
 */
export async function startReplay(
  input: { employee: SessionEmployee; conversationId?: string | null; disruptionId?: string | null },
  options: EventRunOptions = {},
): Promise<string> {
  const db = options.db ?? (await getDb());
  let conversation: ConversationRow;
  if (input.conversationId) conversation = await getVisibleConversation(db, input.employee.id, input.conversationId);
  else if (input.disruptionId) conversation = await conversationForDisruption(input.disruptionId, input.employee.id, db);
  else conversation = await createConversation(db, input.employee.id, { title: "Replay analysis" });
  await failStaleStreams(db, conversation.id);
  if (await hasStreamingReply(db, conversation.id)) throw conflict("An analysis is already running in this chat.");
  schedule(async () => void (await runEventTurn(conversation.id, "replay", "Re-run the analysis on current data.", { ...options, db })));
  return conversation.id;
}

/** Connect the write paths to the triggers. Idempotent; called once at server start (instrumentation.ts). */
export function registerEventTriggers(): void {
  onDataChanged(async info => {
    await afterDataChanged(info).catch(error => console.error("data.changed trigger failed", error instanceof Error ? error.message : error));
  });
  onTaskBlocked(async info => {
    await afterTaskBlocked(info).catch(error => console.error("task.blocked trigger failed", error instanceof Error ? error.message : error));
  });
}

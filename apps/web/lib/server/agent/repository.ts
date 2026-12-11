/**
 * Conversations and messages (pattern from Aceraa chat/repository.ts).
 *
 * Who sees what: plain chats belong to the employee who started them; disruption conversations
 * (with a `disruptionId`, often started by an event run) are shared by every planner
 * (manager and purchasing), because they are the team's analysis of that disruption.
 */
import "server-only";
import { and, asc, conversations, desc, eq, inArray, isNotNull, lt, messages, or, sql, type DbOrTx } from "@sto/db";
import type { MessagePart } from "@sto/shared";
import { forbidden, notFound } from "@/lib/http";

export type ConversationRow = typeof conversations.$inferSelect;
export type MessageRow = typeof messages.$inferSelect;

/** How often the process streaming a reply proves it is still alive. */
export const STREAM_HEARTBEAT_MS = 15_000;
/** A "streaming" reply with no heartbeat for this long was cut off by a crash, restart or deploy. */
export const STALE_STREAM_MS = 45_000;
/** Messages loaded per conversation (the model sees the last 40 plus a summary of older ones). */
export const MESSAGE_LOAD_LIMIT = 200;

export const SYSTEM_EMPLOYEE_ID = "system";

function visibleTo(employeeId: string) {
  return or(eq(conversations.employeeId, employeeId), isNotNull(conversations.disruptionId));
}

export async function createConversation(db: DbOrTx, employeeId: string, values: { title?: string | null; disruptionId?: string | null } = {}): Promise<ConversationRow> {
  const [row] = await db.insert(conversations).values({ employeeId, title: values.title ?? null, disruptionId: values.disruptionId ?? null }).returning();
  return row!;
}

export async function listConversations(db: DbOrTx, employeeId: string, limit = 50) {
  const rows = await db.select().from(conversations).where(visibleTo(employeeId)).orderBy(desc(conversations.updatedAt)).limit(limit);
  if (!rows.length) return [];
  const streaming = await db
    .select({ conversationId: messages.conversationId })
    .from(messages)
    .where(and(inArray(messages.conversationId, rows.map(r => r.id)), eq(messages.status, "streaming")));
  const busy = new Set(streaming.map(s => s.conversationId));
  return rows.map(r => conversationView(r, busy.has(r.id)));
}

export async function getVisibleConversation(db: DbOrTx, employeeId: string, id: string): Promise<ConversationRow> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound("No such chat.");
  const [row] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!row) throw notFound("No such chat.");
  if (row.employeeId !== employeeId && !row.disruptionId) throw forbidden("This chat belongs to someone else.");
  return row;
}

export async function listMessages(db: DbOrTx, conversationId: string): Promise<MessageRow[]> {
  const newest = await db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.createdAt), asc(messages.role)).limit(MESSAGE_LOAD_LIMIT);
  // Oldest first. A user message and its reply share a timestamp (same transaction): after the
  // reverse, the user message comes before its reply.
  return newest.reverse();
}

export function conversationView(r: ConversationRow, streaming = false) {
  return {
    id: r.id,
    title: r.title,
    disruptionId: r.disruptionId,
    employeeId: r.employeeId,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    streaming,
  };
}

export function messageView(m: MessageRow) {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    parts: m.parts as MessagePart[],
    status: m.status,
    model: m.model,
    createdAt: m.createdAt.toISOString(),
  };
}

/** Marks this reply as still being written by a live process. */
export async function touchStream(db: DbOrTx, messageId: string): Promise<void> {
  await db.update(messages).set({ heartbeatAt: new Date() }).where(and(eq(messages.id, messageId), eq(messages.status, "streaming")));
}

/** Closes replies still marked "streaming" whose process stopped sending heartbeats. Returns how many. */
export async function failStaleStreams(db: DbOrTx, conversationId: string, status: "error" | "stopped" = "error"): Promise<number> {
  const cutoff = new Date(Date.now() - STALE_STREAM_MS).toISOString();
  const closed = await db
    .update(messages)
    .set({ status })
    .where(and(eq(messages.conversationId, conversationId), eq(messages.status, "streaming"), lt(sql`coalesce(${messages.heartbeatAt}, ${messages.createdAt})`, sql`${cutoff}::timestamptz`)))
    .returning({ id: messages.id });
  return closed.length;
}

export async function hasStreamingReply(db: DbOrTx, conversationId: string): Promise<boolean> {
  const [busy] = await db.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, conversationId), eq(messages.status, "streaming"))).limit(1);
  return Boolean(busy);
}

export function titleFrom(content: string): string {
  const oneLine = content.replace(/^\[event\]\s*/i, "").replace(/\s+/g, " ").trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 57)}...` : oneLine || "New chat";
}


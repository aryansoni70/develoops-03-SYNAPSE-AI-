/**
 * Agent turns nobody is streaming: started after a response (reject → propose again) or by an
 * event (M7). The reply is saved like any other; open chats pick it up by polling.
 */
import "server-only";
import { conversations, eq, getDb, type Db } from "@sto/db";
import type { SessionEmployee } from "../session";
import { failStaleStreams, hasStreamingReply } from "./repository";
import { runPlannerTurn, type TurnTrigger } from "./run-turn";

export async function runBackgroundTurn(input: {
  conversationId: string;
  employee: SessionEmployee | null;
  content: string;
  trigger: TurnTrigger;
  db?: Db;
}): Promise<{ started: boolean; reason?: string }> {
  const db = input.db ?? (await getDb());
  const [conversation] = await db.select().from(conversations).where(eq(conversations.id, input.conversationId));
  if (!conversation) return { started: false, reason: "no conversation" };
  await failStaleStreams(db, conversation.id);
  if (await hasStreamingReply(db, conversation.id)) return { started: false, reason: "a reply is streaming" };
  try {
    await runPlannerTurn({ conversation, employee: input.employee, content: input.content, trigger: input.trigger, emit: () => undefined, signal: new AbortController().signal, db });
    return { started: true };
  } catch (err) {
    console.error("background planner turn failed", { conversationId: conversation.id, trigger: input.trigger, error: err instanceof Error ? err.message : String(err) });
    return { started: false, reason: "failed" };
  }
}

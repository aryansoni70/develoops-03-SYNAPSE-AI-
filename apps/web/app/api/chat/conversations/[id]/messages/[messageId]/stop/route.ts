import { NextResponse } from "next/server";
import { and, eq, getDb, messages } from "@sto/db";
import { handle, notFound } from "@/lib/http";
import { failStaleStreams, getVisibleConversation } from "@/lib/server/agent/repository";
import { activeTurns } from "@/lib/server/agent/run-turn";
import { requireRole, WORKSPACE_ROLES } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Stop a reply being written. The partial text is kept. */
export function POST(_request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  return handle("POST /api/chat/conversations/:id/messages/:messageId/stop", async () => {
    const employee = await requireRole(...WORKSPACE_ROLES);
    const db = await getDb();
    const { id, messageId } = await params;
    const conversation = await getVisibleConversation(db, employee.id, id);
    if (!/^[0-9a-f-]{36}$/i.test(messageId)) throw notFound("No such message.");
    const [m] = await db.select({ status: messages.status }).from(messages).where(and(eq(messages.id, messageId), eq(messages.conversationId, conversation.id)));
    if (!m) throw notFound("No such message.");
    if (m.status !== "streaming") return NextResponse.json({ stopping: false }, { status: 202 });
    const running = activeTurns.get(messageId);
    if (running) {
      running.abort();
      return NextResponse.json({ stopping: true }, { status: 202 });
    }
    // No process here is writing it (another instance, or it died): close it if its heartbeat stopped.
    const closed = await failStaleStreams(db, conversation.id, "stopped");
    return NextResponse.json({ stopping: closed > 0 }, { status: 202 });
  });
}

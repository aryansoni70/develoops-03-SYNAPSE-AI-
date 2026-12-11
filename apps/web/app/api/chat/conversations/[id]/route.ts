import { NextResponse } from "next/server";
import { getDb } from "@sto/db";
import { handle } from "@/lib/http";
import { conversationView, failStaleStreams, getVisibleConversation, listMessages, messageView } from "@/lib/server/agent/repository";
import { requireRole, WORKSPACE_ROLES } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("GET /api/chat/conversations/:id", async () => {
    const employee = await requireRole(...WORKSPACE_ROLES);
    const db = await getDb();
    const conversation = await getVisibleConversation(db, employee.id, (await params).id);
    // A reply whose process died must not look like it is still being written.
    await failStaleStreams(db, conversation.id);
    const rows = await listMessages(db, conversation.id);
    return NextResponse.json({ ...conversationView(conversation, rows.some(m => m.status === "streaming")), messages: rows.map(messageView) });
  });
}

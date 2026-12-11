import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq, getDb, messages } from "@sto/db";
import type { MessagePart } from "@sto/shared";
import { conflict, handle, notFound, parseBody } from "@/lib/http";
import { getVisibleConversation } from "@/lib/server/agent/repository";
import { requireRole, WORKSPACE_ROLES } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const feedbackSchema = z.object({ value: z.enum(["up", "down"]) }).strict();

/** Thumbs up/down on a finished reply, stored as a `feedback` part (shown on /runs). */
export function POST(request: Request, { params }: { params: Promise<{ id: string; messageId: string }> }) {
  return handle("POST /api/chat/conversations/:id/messages/:messageId/feedback", async () => {
    const employee = await requireRole(...WORKSPACE_ROLES);
    const db = await getDb();
    const { id, messageId } = await params;
    const conversation = await getVisibleConversation(db, employee.id, id);
    const { value } = await parseBody(request, feedbackSchema);
    if (!/^[0-9a-f-]{36}$/i.test(messageId)) throw notFound("No such message.");
    const [m] = await db.select().from(messages).where(and(eq(messages.id, messageId), eq(messages.conversationId, conversation.id), eq(messages.role, "assistant")));
    if (!m) throw notFound("No such message.");
    if (m.status === "streaming") throw conflict("Feedback is available after the reply finishes.");
    const parts = (m.parts as MessagePart[]).filter(p => p.type !== "feedback");
    await db.update(messages).set({ parts: [...parts, { type: "feedback", value }] }).where(eq(messages.id, m.id));
    return NextResponse.json({ saved: true, value });
  });
}

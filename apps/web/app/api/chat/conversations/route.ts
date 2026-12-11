import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@sto/db";
import { handle, parseBody } from "@/lib/http";
import { conversationView, createConversation, listConversations } from "@/lib/server/agent/repository";
import { requireRole, WORKSPACE_ROLES } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const createSchema = z.object({ title: z.string().trim().min(1).max(120).optional(), disruptionId: z.string().uuid().optional() }).strict();

export function GET() {
  return handle("GET /api/chat/conversations", async () => {
    const employee = await requireRole(...WORKSPACE_ROLES);
    return NextResponse.json(await listConversations(await getDb(), employee.id));
  });
}

export function POST(request: Request) {
  return handle("POST /api/chat/conversations", async () => {
    const employee = await requireRole(...WORKSPACE_ROLES);
    const body = await parseBody(request, createSchema);
    const row = await createConversation(await getDb(), employee.id, body);
    return NextResponse.json(conversationView(row), { status: 201 });
  });
}

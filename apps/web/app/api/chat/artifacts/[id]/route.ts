import { NextResponse } from "next/server";
import { eq, getDb, toolArtifacts } from "@sto/db";
import { handle, notFound } from "@/lib/http";
import { getVisibleConversation } from "@/lib/server/agent/repository";
import { requireRole, WORKSPACE_ROLES } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The full data behind a chart or table part (the model only ever saw an id and a preview). */
export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("GET /api/chat/artifacts/:id", async () => {
    const employee = await requireRole(...WORKSPACE_ROLES);
    const db = await getDb();
    const id = (await params).id;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound("No such chart data.");
    const [row] = await db.select().from(toolArtifacts).where(eq(toolArtifacts.id, id));
    if (!row) throw notFound("No such chart data.");
    if (row.conversationId) await getVisibleConversation(db, employee.id, row.conversationId);
    return NextResponse.json({ id: row.id, kind: row.kind, data: row.data, createdAt: row.createdAt.toISOString() });
  });
}

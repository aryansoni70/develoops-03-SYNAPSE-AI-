import { NextResponse } from "next/server";
import { getDb } from "@sto/db";
import { handle } from "@/lib/http";
import { listRunsWithContext } from "@/lib/server/agent/observability";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Recent agent runs with their step timelines and reply feedback (docs/07 `/runs`). Manager only. */
export function GET(request: Request) {
  return handle("GET /api/runs", async () => {
    await requireRole("manager");
    const url = new URL(request.url);
    const db = await getDb();
    const runs = await listRunsWithContext(db, { trigger: url.searchParams.get("trigger") || undefined, status: url.searchParams.get("status") || undefined });
    return NextResponse.json({ runs });
  });
}

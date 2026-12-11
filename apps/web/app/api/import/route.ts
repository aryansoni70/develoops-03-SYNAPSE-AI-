import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { listImports } from "@/lib/server/import";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Recent imports (history on the Import page). */
export function GET() {
  return handle("GET /api/import", async () => {
    const employee = await requireRole("manager", "purchasing");
    return NextResponse.json(await listImports(employee));
  });
}

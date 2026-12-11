import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { getImportData } from "@/lib/server/import";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The rows of one uploaded file (the popup on the Import page). */
export function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle("GET /api/import/[id]", async () => {
    const employee = await requireRole("manager", "purchasing");
    const { id } = await ctx.params;
    return NextResponse.json(await getImportData(id, employee));
  });
}

import { NextResponse } from "next/server";
import { getDb, loadSettings } from "@sto/db";
import { handle, readJson } from "@/lib/http";
import { patchSettings } from "@/lib/server/settings";
import { requireRole, requireSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** The agent run starts after the response (event trigger), so keep the function alive for a turn. */
export const maxDuration = 300;

export function GET() {
  return handle("GET /api/settings", async () => {
    await requireSession();
    return NextResponse.json(await loadSettings(await getDb()));
  });
}

export function PATCH(request: Request) {
  return handle("PATCH /api/settings", async () => {
    const employee = await requireRole("manager");
    const result = await patchSettings(await readJson(request), employee.id);
    return NextResponse.json({ settings: result.value, dataVersion: result.dataVersion, staleRecommendations: result.staleRecommendations });
  });
}

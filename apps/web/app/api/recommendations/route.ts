import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { listRecommendations } from "@/lib/server/recommendations";
import { requireRole, WORKSPACE_ROLES } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Plan cards for a disruption or a chat (docs/08). `?open=1` keeps only draft and stale ones. */
export function GET(request: Request) {
  return handle("GET /api/recommendations", async () => {
    await requireRole(...WORKSPACE_ROLES);
    const url = new URL(request.url);
    const list = await listRecommendations({
      disruptionId: url.searchParams.get("disruption"),
      conversationId: url.searchParams.get("conversation"),
      open: url.searchParams.get("open") === "1",
    });
    return NextResponse.json(list);
  });
}

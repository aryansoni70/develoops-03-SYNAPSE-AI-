import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { getRecommendation } from "@/lib/server/recommendations";
import { requireRole, WORKSPACE_ROLES } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("GET /api/recommendations/:id", async () => {
    await requireRole(...WORKSPACE_ROLES);
    return NextResponse.json(await getRecommendation((await params).id));
  });
}

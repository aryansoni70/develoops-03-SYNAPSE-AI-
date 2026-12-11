import { NextResponse } from "next/server";
import type { CustomerTier } from "@sto/shared";
import { getBoard } from "@/lib/server/board";
import { requireSession } from "@/lib/server/session";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request) {
  return handle("GET /api/board", async () => {
    await requireSession();
    const q = new URL(request.url).searchParams;
    return NextResponse.json(await getBoard({
      disruptionId: q.get("disruption"), locationId: q.get("location"), productId: q.get("product"),
      tier: (q.get("tier") as CustomerTier | null) || null, from: q.get("from"), to: q.get("to"),
    }));
  });
}

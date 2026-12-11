import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { getShopView } from "@/lib/server/shop";
import { requireSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(_request: Request, { params }: { params: Promise<{ locationId: string }> }) {
  return handle("GET /api/shop/:locationId", async () => {
    const employee = await requireSession();
    return NextResponse.json(await getShopView((await params).locationId, employee));
  });
}

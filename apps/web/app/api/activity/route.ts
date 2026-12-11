import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { listActivity } from "@/lib/server/activity";
import { requireSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  return handle("GET /api/activity", async () => {
    await requireSession();
    return NextResponse.json(await listActivity());
  });
}

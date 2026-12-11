import { NextResponse } from "next/server";
import { getDb, writeSeed } from "@sto/db";
import { handle } from "@/lib/http";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function POST() {
  return handle("POST /api/reset", async () => {
    await requireRole("manager");
    await writeSeed(await getDb());
    return NextResponse.json({ ok: true });
  });
}

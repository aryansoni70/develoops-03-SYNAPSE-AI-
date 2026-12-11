import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { resolveDisruption } from "@/lib/server/disruptions";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** An edit can start a `data.changed` agent run after the response: keep the function alive for a turn. */
export const maxDuration = 300;

export function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("PATCH /api/disruptions/:id", async () => {
    const employee = await requireRole("manager", "purchasing");
    await parseBody(request, z.object({ status: z.literal("resolved") }));
    await resolveDisruption((await params).id, employee.id);
    return NextResponse.json({ ok: true });
  });
}

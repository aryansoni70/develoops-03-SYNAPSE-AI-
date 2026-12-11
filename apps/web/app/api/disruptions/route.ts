import { NextResponse } from "next/server";
import { handle, parseBody } from "@/lib/http";
import { listDisruptions, recordDisruption, recordDisruptionSchema } from "@/lib/server/disruptions";
import { afterDisruptionRecorded } from "@/lib/server/events";
import { requireRole, requireSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** The agent run starts after the response (event trigger), so keep the function alive for a turn. */
export const maxDuration = 300;

export function GET(request: Request) {
  return handle("GET /api/disruptions", async () => {
    await requireSession();
    const status = new URL(request.url).searchParams.get("status");
    return NextResponse.json(await listDisruptions(status === "active" || status === "resolved" ? status : undefined));
  });
}

export function POST(request: Request) {
  return handle("POST /api/disruptions", async () => {
    const employee = await requireRole("manager", "purchasing");
    const input = await parseBody(request, recordDisruptionSchema);
    const result = await recordDisruption(input, employee.id);
    const conversationId = await afterDisruptionRecorded(result.disruption.id, employee.id);
    return NextResponse.json({ ...result, conversationId }, { status: 201 });
  });
}

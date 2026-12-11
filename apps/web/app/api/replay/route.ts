import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { startReplay } from "@/lib/server/events";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** The analysis runs after this response, so the function must stay alive for a whole turn. */
export const maxDuration = 300;

const replaySchema = z.object({
  conversationId: z.string().uuid().nullish(),
  disruptionId: z.string().uuid().nullish(),
}).strict();

/** The brief's Replay button (trigger `replay`): re-run the agent's analysis on current data. */
export function POST(request: Request) {
  return handle("POST /api/replay", async () => {
    const employee = await requireRole("manager", "purchasing");
    const body = await parseBody(request, replaySchema);
    const conversationId = await startReplay({ employee, conversationId: body.conversationId, disruptionId: body.disruptionId });
    return NextResponse.json({ conversationId }, { status: 202 });
  });
}

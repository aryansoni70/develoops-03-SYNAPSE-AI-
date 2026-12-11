import { after, NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { runBackgroundTurn } from "@/lib/server/agent/background";
import { rejectRecommendation } from "@/lib/server/recommendations";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** The agent proposes again after the response (docs/08 Reject). */
export const maxDuration = 300;

const rejectSchema = z.object({ reason: z.string().trim().min(1, "Say why you reject this plan.").max(500) });

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("POST /api/recommendations/:id/reject", async () => {
    const employee = await requireRole("manager");
    const body = await parseBody(request, rejectSchema);
    const result = await rejectRecommendation((await params).id, body, employee);
    const conversationId = result.conversationId;
    if (conversationId) after(() => runBackgroundTurn({ conversationId, employee, content: result.followUp, trigger: "chat" }));
    return NextResponse.json({ recommendation: result.recommendation, replanning: Boolean(conversationId) });
  });
}

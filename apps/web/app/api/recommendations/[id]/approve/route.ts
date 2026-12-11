import { after, NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { sendOutbox } from "@/lib/server/email";
import { approveRecommendation } from "@/lib/server/recommendations";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const approveSchema = z.object({ revision: z.number().int().min(1), note: z.string().trim().max(500).nullish() });

/** Manager only: tasks, shipments, reservations, notifications and emails in one write (docs/08 Approve). */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("POST /api/recommendations/:id/approve", async () => {
    const employee = await requireRole("manager");
    const body = await parseBody(request, approveSchema);
    const result = await approveRecommendation((await params).id, body, employee, { appUrl: process.env.APP_URL ?? new URL(request.url).origin });
    after(() => sendOutbox(result.outboxIds));
    return NextResponse.json(result);
  });
}

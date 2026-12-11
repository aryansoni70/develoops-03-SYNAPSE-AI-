import { NextResponse } from "next/server";
import { z } from "zod";
import { planActionInputSchema } from "@sto/shared";
import { handle, parseBody } from "@/lib/http";
import { editRecommendation } from "@/lib/server/recommendations";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const editSchema = z.object({
  actions: z.array(planActionInputSchema.extend({ id: z.string().max(40).optional(), eta: z.string().max(16).nullish() })).max(20),
  save: z.boolean().optional(),
  rationale: z.string().max(600).optional(),
});

/** Validate edited actions live; with `save: true` store them as a new revision (docs/08 Edit). */
export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("POST /api/recommendations/:id/edit", async () => {
    const employee = await requireRole("manager");
    const body = await parseBody(request, editSchema);
    return NextResponse.json(await editRecommendation((await params).id, body, employee));
  });
}

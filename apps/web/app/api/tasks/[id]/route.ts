import { after, NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { sendOutbox } from "@/lib/server/email";
import { requireSession } from "@/lib/server/session";
import { getTaskView, updateTask } from "@/lib/server/tasks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** The agent run starts after the response (event trigger), so keep the function alive for a turn. */
export const maxDuration = 300;

const patchSchema = z.object({
  action: z.enum(["acknowledge", "start", "done", "block", "reassign", "cancel"]),
  reason: z.string().trim().max(500).nullish(),
  assigneeId: z.string().max(40).nullish(),
});

export function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("GET /api/tasks/:id", async () => {
    const employee = await requireSession();
    return NextResponse.json(await getTaskView((await params).id, employee));
  });
}

/** One lifecycle step by the assignee or the manager (docs/08 Task lifecycle). */
export function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("PATCH /api/tasks/:id", async () => {
    const employee = await requireSession();
    const body = await parseBody(request, patchSchema);
    const { task, outboxIds } = await updateTask((await params).id, body, employee);
    if (outboxIds.length) after(() => sendOutbox(outboxIds));
    return NextResponse.json(task);
  });
}

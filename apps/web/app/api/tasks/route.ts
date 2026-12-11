import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { requireSession } from "@/lib/server/session";
import { listTasks } from "@/lib/server/tasks";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The Tasks board: all tasks for the workspace roles, own tasks for staff. */
export function GET(request: Request) {
  return handle("GET /api/tasks", async () => {
    const employee = await requireSession();
    const url = new URL(request.url);
    return NextResponse.json(await listTasks(employee, { recommendationId: url.searchParams.get("recommendation") }));
  });
}

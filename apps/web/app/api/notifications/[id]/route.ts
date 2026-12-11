import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { markRead } from "@/lib/server/notifications";
import { requireSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Opening an item marks it read. */
export function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle("PATCH /api/notifications/:id", async () => {
    const employee = await requireSession();
    await parseBody(request, z.object({ read: z.literal(true) }));
    return NextResponse.json(await markRead(employee.id, (await params).id));
  });
}

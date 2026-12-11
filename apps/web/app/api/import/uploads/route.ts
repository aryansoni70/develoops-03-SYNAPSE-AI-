import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { createUpload } from "@/lib/server/import";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const uploadSchema = z.object({
  filename: z.string().min(1).max(200),
  content: z.string().min(1),
  /** Set when the file is attached in a chat, so the agent and the card can find it. */
  conversationId: z.string().uuid().nullish(),
}).strict();

/** Keep an uploaded CSV as `pending` (limits: 5 MB, 50 000 rows). */
export function POST(request: Request) {
  return handle("POST /api/import/uploads", async () => {
    const employee = await requireRole("manager", "purchasing");
    const body = await parseBody(request, uploadSchema);
    return NextResponse.json(await createUpload(body, employee), { status: 201 });
  });
}

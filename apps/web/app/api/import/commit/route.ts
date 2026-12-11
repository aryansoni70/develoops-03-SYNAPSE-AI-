import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { commitImport } from "@/lib/server/import";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** An import can mark plan cards stale, which starts an agent run after the response. */
export const maxDuration = 300;

const commitSchema = z.object({
  importId: z.string().uuid(),
  target: z.string().max(40),
  mapping: z.record(z.string(), z.string()),
}).strict();

/** Write the valid rows in one transaction and report the rows that were skipped. */
export function POST(request: Request) {
  return handle("POST /api/import/commit", async () => {
    const employee = await requireRole("manager", "purchasing");
    return NextResponse.json(await commitImport(await parseBody(request, commitSchema), employee));
  });
}

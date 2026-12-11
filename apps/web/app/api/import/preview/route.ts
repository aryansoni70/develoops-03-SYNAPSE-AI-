import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, parseBody } from "@/lib/http";
import { previewImport } from "@/lib/server/import";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const importBodySchema = z.object({
  importId: z.string().uuid(),
  target: z.string().max(40).nullish(),
  mapping: z.record(z.string(), z.string()).nullish(),
}).strict();

/** Match columns (or use the given mapping), check every row, change nothing. */
export function POST(request: Request) {
  return handle("POST /api/import/preview", async () => {
    const employee = await requireRole("manager", "purchasing");
    return NextResponse.json(await previewImport(await parseBody(request, importBodySchema), employee));
  });
}

import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { editChoices } from "@/lib/server/recommendations";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Choices for the plan edit form (manager only). */
export function GET() {
  return handle("GET /api/recommendations/choices", async () => {
    await requireRole("manager");
    return NextResponse.json(await editChoices());
  });
}

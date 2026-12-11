import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { emailConfig, listOutbox } from "@/lib/server/email";
import { requireRole, WORKSPACE_ROLES } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Every email the app recorded or sent (docs/08 Email). The provider key is never returned. */
export function GET() {
  return handle("GET /api/outbox", async () => {
    await requireRole(...WORKSPACE_ROLES);
    const { enabled, from, override } = emailConfig();
    return NextResponse.json({ sending: enabled, from, override: Boolean(override), items: await listOutbox() });
  });
}

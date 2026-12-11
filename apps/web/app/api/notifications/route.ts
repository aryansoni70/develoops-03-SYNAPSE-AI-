import { NextResponse } from "next/server";
import { handle } from "@/lib/http";
import { listNotifications, unreadSummary } from "@/lib/server/notifications";
import { requireSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The signed-in person's inbox; `?unread=1` gives the bell count and the newest unread item. */
export function GET(request: Request) {
  return handle("GET /api/notifications", async () => {
    const employee = await requireSession();
    const unread = new URL(request.url).searchParams.get("unread") === "1";
    return NextResponse.json(unread ? await unreadSummary(employee.id) : await listNotifications(employee.id));
  });
}

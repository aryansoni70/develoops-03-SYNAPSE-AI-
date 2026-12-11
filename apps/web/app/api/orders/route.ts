import { NextResponse } from "next/server";
import { handle, parseBody } from "@/lib/http";
import { createOrder, createOrderSchema } from "@/lib/server/entities";
import { entityCollection } from "@/lib/server/entity-routes";
import { requireRole } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** An edit can start a `data.changed` agent run after the response: keep the function alive for a turn. */
export const maxDuration = 300;
export const { GET } = entityCollection("orders");

export function POST(request: Request) {
  return handle("POST /api/orders", async () => {
    const employee = await requireRole("manager");
    const result = await createOrder(await parseBody(request, createOrderSchema), employee.id);
    return NextResponse.json({ row: result.value, dataVersion: result.dataVersion }, { status: 201 });
  });
}

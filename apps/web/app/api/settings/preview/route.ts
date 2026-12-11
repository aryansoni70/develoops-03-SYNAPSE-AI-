import { NextResponse } from "next/server";
import { getDb, loadOpsData } from "@sto/db";
import { orderScores } from "@sto/shared";
import { handle, parseBody } from "@/lib/http";
import { settingsPatchSchema } from "@/lib/server/settings";
import { requireSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const previewSchema = settingsPatchSchema.pick({ priorityWeights: true }).required();

/** Scores under proposed weights next to the current ones (no write). */
export function POST(request: Request) {
  return handle("POST /api/settings/preview", async () => {
    await requireSession();
    const { priorityWeights } = await parseBody(request, previewSchema);
    const data = await loadOpsData(await getDb());
    const now = orderScores(data);
    const next = orderScores(data, priorityWeights);
    const customers = new Map(data.customers.map(c => [c.id, c]));
    const rows = data.orders.filter(o => o.status === "open").map(o => ({
      orderId: o.id,
      customerName: customers.get(o.customerId)?.name ?? o.customerId,
      tier: customers.get(o.customerId)?.tier ?? "standard",
      current: now.get(o.id)?.total ?? 0,
      proposed: next.get(o.id)?.total ?? 0,
    }));
    const rank = (key: "current" | "proposed") => new Map([...rows].sort((a, b) => b[key] - a[key]).map((r, i) => [r.orderId, i + 1]));
    const currentRank = rank("current");
    const proposedRank = rank("proposed");
    return NextResponse.json(rows.map(r => ({ ...r, currentRank: currentRank.get(r.orderId)!, proposedRank: proposedRank.get(r.orderId)! })).sort((a, b) => a.proposedRank - b.proposedRank));
  });
}

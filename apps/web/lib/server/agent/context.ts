/**
 * The per-turn `<ops_context>` block (docs/05 "Context management"), computed by code every turn
 * and sent with the latest user message so the system prompt stays cacheable. Small (≤ ~1 500
 * tokens): the model uses tools for any detail. Pattern from Aceraa context.ts.
 */
import "server-only";
import { desc, disruptions, eq, inArray, recommendations, type DbOrTx } from "@sto/db";
import { STRATEGIES, computeKpis, project, rupees, timeLabel, type OpsData } from "@sto/shared";
import type { SessionEmployee } from "@/lib/server/session";

export interface PlannerContext {
  now: string;
  timezone: string;
  companyName: string;
  horizon: { start: string; days: number };
  employee: { name: string; role: string } | null;
  conversationDisruption: { id: string; title: string } | null;
  activeDisruptions: { id: string; title: string; type: string; window: string; recordedAt: string }[];
  budget: { total: number; spent: number; left: number };
  defaultStrategy: string;
  atRisk: { orders: number; units: number; value: number };
  firstBreach: { orderId: string; customer: string; tier: string; location: string; due: string; short: number } | null;
  openCards: { id: string; title: string; revision: number; stale: boolean }[];
  lastDecision: { title: string; status: string } | null;
  dataVersion: number;
}

/** The wall-clock time in the company time zone, "YYYY-MM-DD HH:MM". */
export function localNow(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
    const get = (type: string) => parts.find(p => p.type === type)?.value ?? "00";
    return `${get("year")}-${get("month")}-${get("day")} ${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}`;
  } catch {
    return new Date().toISOString().slice(0, 16).replace("T", " ");
  }
}

export async function buildPlannerContext(
  db: DbOrTx,
  data: OpsData,
  employee: SessionEmployee | null,
  conversation: { disruptionId: string | null },
): Promise<PlannerContext> {
  const projection = project(data);
  const kpis = computeKpis(data, projection);
  const customers = new Map(data.customers.map(c => [c.id, c]));
  const locations = new Map(data.locations.map(l => [l.id, l.name]));
  const [active, cards, decided] = await Promise.all([
    db.select().from(disruptions).where(eq(disruptions.status, "active")).orderBy(desc(disruptions.createdAt)).limit(5),
    db.select().from(recommendations).where(inArray(recommendations.status, ["draft", "stale"])).orderBy(desc(recommendations.createdAt)).limit(5),
    db.select().from(recommendations).where(inArray(recommendations.status, ["approved", "rejected"])).orderBy(desc(recommendations.decidedAt)).limit(1),
  ]);
  let conversationDisruption: PlannerContext["conversationDisruption"] = null;
  if (conversation.disruptionId) {
    const [row] = active.some(d => d.id === conversation.disruptionId)
      ? active.filter(d => d.id === conversation.disruptionId)
      : await db.select().from(disruptions).where(eq(disruptions.id, conversation.disruptionId));
    if (row) conversationDisruption = { id: row.id, title: row.title };
  }
  const fb = kpis.firstBreach;
  const fbCustomer = fb ? customers.get(fb.customerId) : undefined;
  return {
    now: localNow(data.settings.timezone),
    timezone: data.settings.timezone,
    companyName: data.settings.companyName,
    horizon: { start: data.settings.horizonStart, days: data.settings.horizonDays },
    employee: employee ? { name: employee.name, role: employee.role } : null,
    conversationDisruption,
    activeDisruptions: active.map(d => ({
      id: d.id,
      title: d.title,
      type: d.type,
      window: `${timeLabel(d.startsAt)}–${timeLabel(d.endsAt)}`,
      recordedAt: d.createdAt.toISOString().slice(0, 16).replace("T", " ") + " UTC",
    })),
    budget: { total: kpis.budget, spent: kpis.budgetSpent, left: kpis.budgetLeft },
    defaultStrategy: data.settings.defaultStrategy,
    atRisk: { orders: kpis.ordersAtRisk, units: kpis.unitsShort, value: kpis.valueAtRisk },
    firstBreach: fb
      ? { orderId: fb.orderId, customer: fbCustomer?.name ?? fb.customerId, tier: fbCustomer?.tier ?? "standard", location: locations.get(fb.locationId) ?? fb.locationId, due: timeLabel(fb.due), short: fb.short }
      : null,
    openCards: cards.map(c => ({ id: c.id, title: c.title, revision: c.currentRevision, stale: c.status === "stale" || c.dataVersion !== data.settings.dataVersion })),
    lastDecision: decided[0] ? { title: decided[0].title, status: decided[0].status } : null,
    dataVersion: data.settings.dataVersion,
  };
}

export function renderPlannerContext(c: PlannerContext): string {
  const lines = ["<ops_context>"];
  lines.push(`Company: ${c.companyName}. Now: ${c.now} (${c.timezone}). Planning horizon: ${timeLabel(c.horizon.start)}, ${c.horizon.days} days.${c.employee ? ` Signed in: ${c.employee.name} (${c.employee.role}).` : " Run started by the system."}`);
  if (c.conversationDisruption) lines.push(`This conversation is about disruption "${c.conversationDisruption.title}" (disruptionId ${c.conversationDisruption.id}).`);
  if (c.activeDisruptions.length) {
    lines.push(`Active disruptions: ${c.activeDisruptions.map(d => `${d.title} (${d.type}, ${d.window}, id ${d.id}, recorded ${d.recordedAt})`).join("; ")}.`);
  } else lines.push("Active disruptions: none.");
  lines.push(`Budget: ${rupees(c.budget.total)}, spent/reserved ${rupees(c.budget.spent)}, left ${rupees(c.budget.left)}. Default strategy: ${STRATEGIES[c.defaultStrategy as keyof typeof STRATEGIES]?.label ?? c.defaultStrategy} (${c.defaultStrategy}).`);
  if (c.atRisk.orders) {
    const fb = c.firstBreach;
    lines.push(`At risk: ${c.atRisk.orders} order${c.atRisk.orders === 1 ? "" : "s"}, ${c.atRisk.units} units short, value ${rupees(c.atRisk.value)}.${fb ? ` First breach: ${fb.orderId} ${fb.customer} (${fb.tier}) at ${fb.location}, due ${fb.due}, short ${fb.short}.` : ""}`);
  } else lines.push("At risk: none. Every open order is covered.");
  lines.push(`Open cards: ${c.openCards.length ? c.openCards.map(card => `"${card.title}" (recommendationId ${card.id}, revision ${card.revision}${card.stale ? ", stale" : ""})`).join("; ") : "none"}. Last decision: ${c.lastDecision ? `"${c.lastDecision.title}" ${c.lastDecision.status}` : "none"}.`);
  lines.push(`Data version: ${c.dataVersion} (numbers above are for this version).`);
  lines.push("Use tools for any detail. Do not compute stock or costs yourself.");
  lines.push("</ops_context>");
  return lines.join("\n");
}

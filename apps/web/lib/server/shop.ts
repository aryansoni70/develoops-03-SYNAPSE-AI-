import "server-only";
import { customers as customersTable, desc, eq, getDb, loadOpsData, recommendationRevisions, recommendations, tasks } from "@sto/db";
import { addHours, project, timeLabel } from "@sto/shared";
import { forbidden, notFound } from "@/lib/http";
import { enrichOrders } from "./board";
import { loadContacts } from "./recommendations";
import type { SessionEmployee } from "./session";
import { customerMessage } from "./task-message";

/** Shop view: orders for the location, incoming stock, and customers to call. */
export async function getShopView(locationId: string, employee: SessionEmployee) {
  if (employee.role === "shop_staff" && employee.locationId !== locationId) throw forbidden("You can only see your own shop.");
  const db = await getDb();
  const data = await loadOpsData(db);
  const location = data.locations.find(l => l.id === locationId);
  if (!location) throw notFound("No such location.");
  const projection = project(data);
  const orders = enrichOrders(data, projection).filter(o => o.locationId === locationId).sort((a, b) => a.due.localeCompare(b.due));
  const names = new Map([...data.locations.map(l => [l.id, l.name] as const), ...data.suppliers.map(s => [s.id, s.name] as const)]);
  const incoming = data.shipments
    .filter(s => s.destinationLocationId === locationId && (s.status === "scheduled" || s.status === "in_transit"))
    .sort((a, b) => a.eta.localeCompare(b.eta))
    .map(s => ({
      id: s.id, units: s.units, productId: s.productId, eta: s.eta, etaLabel: timeLabel(s.eta), status: s.status, origin: s.origin,
      from: names.get(s.supplierId ?? s.sourceLocationId ?? "") ?? s.supplierId ?? s.sourceLocationId ?? "",
    }));
  const customers = new Map((await db.select().from(customersTable)).map(c => [c.id, c]));
  // The message to read out: the approved plan's (agent-drafted) text, else a template draft.
  const approvedCalls = await db
    .select({ calls: recommendationRevisions.customerCalls })
    .from(recommendations)
    .innerJoin(recommendationRevisions, eq(recommendationRevisions.recommendationId, recommendations.id))
    .where(eq(recommendations.status, "approved"))
    .orderBy(desc(recommendations.decidedAt));
  const drafted = new Map<string, string>();
  for (const row of approvedCalls) for (const c of row.calls) if (!drafted.has(c.orderId)) drafted.set(c.orderId, c.message);
  const callTasks = (await db.select().from(tasks).where(eq(tasks.kind, "call_customer"))).filter(t => t.status !== "cancelled");
  const contacts = await loadContacts(db);
  const calls = orders.filter(o => o.atRisk || callTasks.some(t => t.orderIds.includes(o.orderId) && t.status !== "done")).map(o => {
    const c = customers.get(o.customerId);
    const newTimeLocal = o.lateByHours !== null ? addHours(o.due, Math.ceil(o.lateByHours)) : null;
    const task = callTasks.find(t => t.orderIds.includes(o.orderId));
    const message = drafted.get(o.orderId)
      ?? customerMessage({ data, contacts }, { orderId: o.orderId, situation: newTimeLocal ? (o.short < o.units ? "partial" : "late") : o.atRisk ? "not_filled" : "on_time_after_change", newTime: newTimeLocal, companyName: data.settings.companyName }).text;
    return {
      message,
      task: task ? { id: task.id, status: task.status, assigneeId: task.assigneeId } : null,
      orderId: o.orderId, customerName: o.customerName, phone: c?.phone ?? null, email: c?.email ?? null, channel: c?.preferredChannel ?? "phone",
      due: o.due, dueLabel: o.dueLabel, units: o.units, short: o.short,
      newTime: o.lateByHours !== null ? timeLabel(addHours(o.due, Math.ceil(o.lateByHours))) : null,
    };
  });
  return { location: { id: location.id, name: location.name, kind: location.kind }, today: data.settings.horizonStart, orders, incoming, calls };
}
export type ShopView = Awaited<ReturnType<typeof getShopView>>;

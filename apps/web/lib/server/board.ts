import "server-only";
import { customers as customersTable, desc, disruptions, eq, getDb, loadOpsData, type Db } from "@sto/db";
import {
  budgetLeft, comparePlans, computeKpis, optionCapacityLeft, orderScores, project, stockTimeline, timeLabel, usableOptions,
  type CustomerTier, type OpsData, type OrderProjection,
} from "@sto/shared";

export interface BoardFilters {
  locationId?: string | null;
  productId?: string | null;
  tier?: CustomerTier | null;
  from?: string | null;
  to?: string | null;
  disruptionId?: string | null;
}

export function enrichOrders(data: OpsData, projection: OrderProjection[]) {
  const customers = new Map(data.customers.map(c => [c.id, c]));
  const locations = new Map(data.locations.map(l => [l.id, l.name]));
  const products = new Map(data.products.map(p => [p.id, p.name]));
  const orders = new Map(data.orders.map(o => [o.id, o]));
  const scores = orderScores(data);
  return projection.filter(p => !p.forecast).map(p => {
    const order = orders.get(p.orderId)!;
    const customer = customers.get(p.customerId);
    return {
      ...p,
      customerName: customer?.name ?? p.customerId,
      tier: customer?.tier ?? "standard",
      locationName: locations.get(p.locationId) ?? p.locationId,
      productName: products.get(p.productId) ?? p.productId,
      unitPrice: order.unitPrice,
      latePenaltyPerDay: order.latePenaltyPerDay,
      dueLabel: timeLabel(p.due),
      score: scores.get(p.orderId) ?? null,
    };
  });
}
export type BoardOrder = ReturnType<typeof enrichOrders>[number];

export function describeOptions(data: OpsData, projection: OrderProjection[]) {
  const suppliers = new Map(data.suppliers.map(s => [s.id, s]));
  const locations = new Map(data.locations.map(l => [l.id, l.name]));
  const usable = new Set(usableOptions(data).map(o => o.id));
  const atRisk = projection.filter(p => p.atRisk && !p.forecast);
  return data.options.map(o => ({
    ...o,
    sourceName: o.supplierId ? (suppliers.get(o.supplierId)?.name ?? o.supplierId) : (locations.get(o.sourceLocationId ?? "") ?? o.sourceLocationId ?? ""),
    supplierStatus: o.supplierId ? (suppliers.get(o.supplierId)?.status ?? null) : null,
    destinationNames: o.destinations.map(d => locations.get(d) ?? d),
    capacityLeft: optionCapacityLeft(data, o),
    usable: usable.has(o.id),
    etaLabel: timeLabel(o.eta),
    landsInTimeFor: atRisk.filter(p => p.productId === o.productId && o.destinations.includes(p.locationId) && o.eta <= p.due).map(p => p.orderId),
  }));
}

function sentence(data: OpsData, kpis: ReturnType<typeof computeKpis>, rows: BoardOrder[]): string {
  if (!kpis.ordersAtRisk) return `All ${kpis.ordersTotal} open orders are covered with current stock and arrivals.`;
  const first = rows.find(r => r.orderId === kpis.firstBreach?.orderId);
  return `${kpis.ordersAtRisk} ${kpis.ordersAtRisk === 1 ? "order is" : "orders are"} at risk (${kpis.unitsShort} units short). ${first ? `${first.customerName} (${first.tier}) breaks first: ${first.orderId} at ${first.locationName}, due ${first.dueLabel}, short ${first.short}.` : ""}`.trim();
}

export async function getBoard(filters: BoardFilters = {}, db?: Db) {
  const database = db ?? (await getDb());
  const data = await loadOpsData(database);
  const projection = project(data);
  let rows = enrichOrders(data, projection);
  if (filters.locationId) rows = rows.filter(r => r.locationId === filters.locationId);
  if (filters.productId) rows = rows.filter(r => r.productId === filters.productId);
  if (filters.tier) rows = rows.filter(r => r.tier === filters.tier);
  if (filters.from) rows = rows.filter(r => r.due >= filters.from!);
  if (filters.to) rows = rows.filter(r => r.due <= filters.to! + (filters.to!.length === 10 ? "T23:59" : ""));
  const visible = new Set(rows.map(r => r.orderId));
  const kpis = computeKpis(data, projection.filter(p => visible.has(p.orderId)));

  const active = await database.select().from(disruptions).where(eq(disruptions.status, "active")).orderBy(desc(disruptions.createdAt));
  const disruption = (filters.disruptionId ? active.find(d => d.id === filters.disruptionId) : undefined) ?? active[0] ?? null;

  const productIds = filters.productId ? [filters.productId] : data.products.map(p => p.id);
  const timelineLocations = data.locations.filter(l => (filters.locationId ? l.id === filters.locationId : data.orders.some(o => o.locationId === l.id)));
  const timelines = timelineLocations.flatMap(l =>
    productIds.filter(pid => data.orders.some(o => o.productId === pid && o.locationId === l.id)).map(pid => ({
      locationId: l.id, locationName: l.name, productId: pid, productName: data.products.find(p => p.id === pid)?.name ?? pid,
      points: stockTimeline(data, l.id, pid),
    })),
  );

  return {
    settings: data.settings,
    dataVersion: data.settings.dataVersion,
    budgetLeft: budgetLeft(data),
    disruption: disruption ? { ...disruption, createdAt: disruption.createdAt.toISOString() } : null,
    activeDisruptions: active.map(d => ({ id: d.id, title: d.title, conversationId: d.conversationId })),
    kpis,
    summary: disruption?.briefSummary ?? sentence(data, kpis, rows),
    summaryByAgent: Boolean(disruption?.briefSummary),
    orders: rows,
    options: describeOptions(data, projection),
    timelines,
    comparison: comparePlans(data),
    filters: {
      locations: data.locations.map(l => ({ id: l.id, name: l.name, kind: l.kind })),
      products: data.products.map(p => ({ id: p.id, name: p.name })),
      tiers: ["strategic", "key", "standard"] as CustomerTier[],
      horizonStart: data.settings.horizonStart,
      horizonDays: data.settings.horizonDays,
    },
    customers: (await database.select({ id: customersTable.id, name: customersTable.name }).from(customersTable)).map(c => c),
  };
}
export type Board = Awaited<ReturnType<typeof getBoard>>;

/**
 * Read tools (docs/06-tools.md): safe, no side effects. Every result that comes from the
 * projection carries `dataVersion`. Lists are `{ items ≤ limit (default 20, max 50), total, cursor? }`.
 * Customer phone/email never leave here except through `get_customer`.
 */
import "server-only";
import {
  asc, count, customers as customersTable, desc, disruptionEffects, disruptions, employees as employeesTable, eq, inArray, notInArray,
  recommendations, supplierProducts, suppliers as suppliersTable, tasks, toolArtifacts,
} from "@sto/db";
import { budgetLeft, computeKpis, customerScores, optionCapacityLeft, orderScores, project, stockTimeline, timeLabel, usableOptions, type OpsData } from "@sto/shared";
import { enrichOrders } from "@/lib/server/board";
import { defineTool, toolError, type PlannerTool } from "../tools";

export const DEFAULT_PAGE = 20;

/** One page of a list. The cursor is the offset of the next page. */
export function page<T>(all: T[], cursor?: string, limit?: number) {
  const start = Math.max(0, Number.parseInt(cursor ?? "0", 10) || 0);
  const size = Math.min(limit ?? DEFAULT_PAGE, 50);
  const items = all.slice(start, start + size);
  const next = start + size < all.length ? String(start + size) : undefined;
  return { items, total: all.length, ...(next ? { cursor: next } : {}) };
}

const names = (data: OpsData) => ({
  location: new Map(data.locations.map(l => [l.id, l.name])),
  product: new Map(data.products.map(p => [p.id, p.name])),
  customer: new Map(data.customers.map(c => [c.id, c])),
  supplier: new Map(data.suppliers.map(s => [s.id, s.name])),
  employee: new Map(data.employees.map(e => [e.id, e.name])),
});

function requireLocation(data: OpsData, id: string | undefined) {
  if (id && !data.locations.some(l => l.id === id)) throw toolError(`No location ${id}. Locations: ${data.locations.map(l => `${l.id} (${l.name})`).join(", ")}.`);
}
function requireProduct(data: OpsData, id: string | undefined) {
  if (id && !data.products.some(p => p.id === id)) throw toolError(`No product ${id}. Products: ${data.products.map(p => `${p.id} (${p.name})`).join(", ")}.`);
}

function riskRow(o: ReturnType<typeof enrichOrders>[number]) {
  return {
    orderId: o.orderId,
    customer: o.customerName,
    customerId: o.customerId,
    tier: o.tier,
    location: o.locationName,
    locationId: o.locationId,
    product: o.productName,
    productId: o.productId,
    units: o.units,
    due: o.due,
    dueLabel: o.dueLabel,
    short: o.short,
    state: o.state,
    lateByHours: o.lateByHours,
    locked: o.locked,
    priority: o.score?.total ?? o.priority,
  };
}

export const getRiskOverviewTool = defineTool("get_risk_overview", {
  description:
    "What breaks first: KPIs (orders at risk, units short, value at risk, first breach), the at-risk orders sorted by due time with customer, tier, location, shortfall, late-by hours and priority, the budget left and the data version. Optional filters by disruption, location or product. Call this first for any question about impact or risk.",
  step: "Checking what breaks first",
  async run(input, t) {
    const data = await t.data();
    requireLocation(data, input.locationId);
    requireProduct(data, input.productId);
    const projection = project(data);
    let rows = enrichOrders(data, projection);
    if (input.locationId) rows = rows.filter(r => r.locationId === input.locationId);
    if (input.productId) rows = rows.filter(r => r.productId === input.productId);
    const visible = new Set(rows.map(r => r.orderId));
    const kpis = computeKpis(data, projection.filter(p => visible.has(p.orderId)));
    const disruptionRows = input.disruptionId
      ? await t.db.select().from(disruptions).where(eq(disruptions.id, input.disruptionId))
      : await t.db.select().from(disruptions).where(eq(disruptions.status, "active")).orderBy(desc(disruptions.createdAt));
    if (input.disruptionId && !disruptionRows.length) throw toolError(`No disruption ${input.disruptionId}. Use list_disruptions to find ids.`);
    const first = kpis.firstBreach ? rows.find(r => r.orderId === kpis.firstBreach!.orderId) : undefined;
    const atRisk = rows.filter(r => r.atRisk).sort((a, b) => a.due.localeCompare(b.due) || b.priority - a.priority);
    return {
      kpis: {
        ordersAtRisk: kpis.ordersAtRisk,
        ordersTotal: kpis.ordersTotal,
        unitsShort: kpis.unitsShort,
        valueAtRisk: kpis.valueAtRisk,
        firstBreach: first ? { orderId: first.orderId, customer: first.customerName, tier: first.tier, location: first.locationName, due: first.due, dueLabel: first.dueLabel, short: first.short } : null,
      },
      atRiskOrders: atRisk.slice(0, DEFAULT_PAGE).map(riskRow),
      atRiskTotal: atRisk.length,
      budget: kpis.budget,
      budgetLeft: kpis.budgetLeft,
      activeDisruptions: disruptionRows.map(d => ({ id: d.id, title: d.title, type: d.type, startsAt: d.startsAt, endsAt: d.endsAt, status: d.status })),
      dataVersion: data.settings.dataVersion,
    };
  },
});

export const listOrdersTool = defineTool("list_orders", {
  description: "Customer orders with their projected status (covered, late or not filled), shortfall and priority. Filter by status (at_risk, covered, all), location, customer or due-before time. Paginated: pass the returned cursor for the next page.",
  step: "Looking at customer orders",
  async run(input, t) {
    const data = await t.data();
    requireLocation(data, input.locationId);
    if (input.customerId && !data.customers.some(c => c.id === input.customerId)) throw toolError(`No customer ${input.customerId}. Use list_customers to find ids.`);
    let rows = enrichOrders(data, project(data));
    if (input.status === "at_risk") rows = rows.filter(r => r.atRisk);
    if (input.status === "covered") rows = rows.filter(r => !r.atRisk);
    if (input.locationId) rows = rows.filter(r => r.locationId === input.locationId);
    if (input.customerId) rows = rows.filter(r => r.customerId === input.customerId);
    if (input.dueBefore) rows = rows.filter(r => r.due <= input.dueBefore! + (input.dueBefore!.length === 10 ? "T23:59" : ""));
    rows.sort((a, b) => a.due.localeCompare(b.due) || a.orderId.localeCompare(b.orderId));
    return { ...page(rows.map(riskRow), input.cursor, input.limit), dataVersion: data.settings.dataVersion };
  },
});

export const getOrderTool = defineTool("get_order", {
  description: "One order in detail: units, due time, price, late penalty, lock, its customer, and the projection trace (stock available when it comes due, arrivals counted, shortfall, when it could be filled late).",
  step: "Opening order {orderId}",
  async run({ orderId }, t) {
    const data = await t.data();
    const order = data.orders.find(o => o.id === orderId);
    if (!order) throw toolError(`No order ${orderId}. Use list_orders to find ids.`);
    const n = names(data);
    const p = project(data).find(x => x.orderId === orderId);
    const customer = n.customer.get(order.customerId);
    const score = orderScores(data).get(orderId);
    return {
      orderId: order.id,
      status: order.status,
      customer: customer ? { id: customer.id, name: customer.name, tier: customer.tier, customerSince: customer.customerSince } : { id: order.customerId },
      product: n.product.get(order.productId) ?? order.productId,
      productId: order.productId,
      location: n.location.get(order.locationId) ?? order.locationId,
      locationId: order.locationId,
      units: order.units,
      due: order.due,
      dueLabel: timeLabel(order.due),
      unitPrice: order.unitPrice,
      value: order.units * order.unitPrice,
      latePenaltyPerDay: order.latePenaltyPerDay,
      locked: order.locked,
      priority: score ?? null,
      projection: p
        ? {
            state: p.state,
            atRisk: p.atRisk,
            stockAvailableAtDue: p.available,
            arrivalsCounted: p.arrivalsCounted,
            short: p.short,
            lateByHours: p.lateByHours,
            coverableAt: p.coverableAt,
            coverableAtLabel: p.coverableAt ? timeLabel(p.coverableAt) : null,
          }
        : null,
      dataVersion: data.settings.dataVersion,
    };
  },
});

export const getInventoryTool = defineTool("get_inventory", {
  description: "Stock per location and product: on hand, reserved, available (on hand minus reserved), safety stock, and the next scheduled arrivals.",
  step: "Checking stock",
  async run(input, t) {
    const data = await t.data();
    requireLocation(data, input.locationId);
    requireProduct(data, input.productId);
    const n = names(data);
    const rows = data.inventory
      .filter(i => (!input.locationId || i.locationId === input.locationId) && (!input.productId || i.productId === input.productId))
      .map(i => {
        const arrivals = data.shipments
          .filter(s => s.destinationLocationId === i.locationId && s.productId === i.productId && (s.status === "scheduled" || s.status === "in_transit"))
          .sort((a, b) => a.eta.localeCompare(b.eta))
          .slice(0, 3)
          .map(s => ({ shipmentId: s.id, units: s.units, eta: s.eta, etaLabel: timeLabel(s.eta), from: s.supplierId ? n.supplier.get(s.supplierId) ?? s.supplierId : n.location.get(s.sourceLocationId ?? "") ?? s.sourceLocationId, status: s.status }));
        return {
          locationId: i.locationId,
          location: n.location.get(i.locationId) ?? i.locationId,
          productId: i.productId,
          product: n.product.get(i.productId) ?? i.productId,
          onHand: i.onHand,
          reserved: i.reserved,
          available: i.onHand - i.reserved,
          safetyStock: i.safetyStock,
          nextArrivals: arrivals,
        };
      });
    return { ...page(rows, undefined, 50), dataVersion: data.settings.dataVersion };
  },
});

/** Five points that tell the story: start, first shortfall, lowest stock, last due, end. */
function previewPoints<T extends { t: string; onHand: number; short: number }>(points: T[]): T[] {
  if (points.length <= 5) return points;
  const pick = new Set<number>([0, points.length - 1]);
  const firstShort = points.findIndex(p => p.short > 0);
  if (firstShort >= 0) pick.add(firstShort);
  let low = 0;
  points.forEach((p, i) => { if (p.onHand < points[low]!.onHand) low = i; });
  pick.add(low);
  for (let i = 1; pick.size < 5 && i < points.length - 1; i++) pick.add(Math.round((i * (points.length - 1)) / 4));
  return [...pick].sort((a, b) => a - b).slice(0, 5).map(i => points[i]!);
}

export const getStockTimelineTool = defineTool("get_stock_timeline", {
  description:
    "Stock over time at one location for one product: a point at the start and at every arrival or due time, with stock on hand, cumulative promised units, arrivals, due orders and shortfall. The full series is stored server-side; you get a timelineId and a 5-point preview. Pass the timelineId to display_chart (kind stock_timeline) to show it.",
  step: "Building the stock timeline",
  async run(input, t) {
    const data = await t.data();
    requireLocation(data, input.locationId);
    requireProduct(data, input.productId);
    const n = names(data);
    let points = stockTimeline(data, input.locationId, input.productId);
    if (input.from) points = points.filter(p => p.t >= input.from!);
    if (input.to) points = points.filter(p => p.t <= input.to! + (input.to!.length === 10 ? "T23:59" : ""));
    const stored = {
      locationId: input.locationId,
      locationName: n.location.get(input.locationId) ?? input.locationId,
      productId: input.productId,
      productName: n.product.get(input.productId) ?? input.productId,
      points,
      dataVersion: data.settings.dataVersion,
    };
    const [row] = await t.db.insert(toolArtifacts).values({ kind: "stock_timeline", conversationId: t.conversationId, data: stored }).returning({ id: toolArtifacts.id });
    const firstShort = points.find(p => p.short > 0);
    return {
      timelineId: row!.id,
      location: stored.locationName,
      product: stored.productName,
      points: points.length,
      firstShortfall: firstShort ? { t: firstShort.t, label: firstShort.label, short: firstShort.short, orders: firstShort.shortOrders } : null,
      preview: previewPoints(points).map(p => ({ t: p.t, label: p.label, onHand: p.onHand, demandCumulative: p.demandCumulative, arrivals: p.arrivals, dueOrders: p.dueOrders, short: p.short })),
      dataVersion: data.settings.dataVersion,
    };
  },
});

export const listSuppliersTool = defineTool("list_suppliers", {
  description: "Suppliers with status (active, paused, blocked), kind (primary or backup), reliability, and per product: unit cost, lead time in hours, capacity per day, minimum order and destinations.",
  step: "Checking suppliers",
  async run(input, t) {
    const data = await t.data();
    requireProduct(data, input.productId);
    const n = names(data);
    const [rows, offers] = await Promise.all([
      t.db.select().from(suppliersTable).orderBy(asc(suppliersTable.id)),
      t.db.select().from(supplierProducts),
    ]);
    const items = rows
      .filter(s => !input.status || s.status === input.status)
      .map(s => ({
        id: s.id,
        name: s.name,
        kind: s.kind,
        status: s.status,
        city: s.city,
        reliability: s.reliability,
        products: offers
          .filter(o => o.supplierId === s.id && (!input.productId || o.productId === input.productId))
          .map(o => ({ productId: o.productId, product: n.product.get(o.productId) ?? o.productId, unitCost: o.unitCost, leadTimeHours: o.leadTimeHours, capacityPerDay: o.capacityPerDay, minOrderQty: o.minOrderQty, destinations: o.destinations.map(d => n.location.get(d) ?? d) })),
      }))
      .filter(s => !input.productId || s.products.length > 0);
    return { ...page(items, undefined, 50), dataVersion: data.settings.dataVersion };
  },
});

export const listOptionsTool = defineTool("list_options", {
  description:
    "Ways to get stock where it is needed (warehouse transfers, backup suppliers, expedites, reroutes): source, destinations, remaining capacity after approved actions, ETA, cost per unit, whether it is usable now, and which at-risk orders it lands in time for.",
  step: "Listing ways to get stock",
  async run(input, t) {
    const data = await t.data();
    requireProduct(data, input.productId);
    requireLocation(data, input.toLocationId);
    const n = names(data);
    const projection = project(data);
    const usable = new Set(usableOptions(data).map(o => o.id));
    const atRisk = projection.filter(p => p.atRisk && !p.forecast);
    const items = data.options
      .filter(o => (!input.productId || o.productId === input.productId) && (!input.toLocationId || o.destinations.includes(input.toLocationId)) && (!input.kind || o.kind === input.kind))
      .map(o => ({
        optionId: o.id,
        kind: o.kind,
        product: n.product.get(o.productId) ?? o.productId,
        source: o.supplierId ? n.supplier.get(o.supplierId) ?? o.supplierId : n.location.get(o.sourceLocationId ?? "") ?? o.sourceLocationId,
        destinations: o.destinations.map(d => ({ id: d, name: n.location.get(d) ?? d })),
        capacityLeft: optionCapacityLeft(data, o),
        eta: o.eta,
        etaLabel: timeLabel(o.eta),
        costPerUnit: o.costPerUnit,
        usable: usable.has(o.id),
        validUntil: o.validUntil,
        landsInTimeFor: atRisk.filter(p => p.productId === o.productId && o.destinations.includes(p.locationId) && o.eta <= p.due).map(p => p.orderId),
      }));
    return { ...page(items, undefined, 50), budgetLeft: budgetLeft(data), dataVersion: data.settings.dataVersion };
  },
});

export const getCustomerTool = defineTool("get_customer", {
  description: "One customer: tier, customer since, lifetime revenue, margin, contact (name, phone, email, preferred channel), open orders with projected status, and the priority score with its breakdown.",
  step: "Looking up {customerId}",
  async run({ customerId }, t) {
    const data = await t.data();
    const [row] = await t.db.select().from(customersTable).where(eq(customersTable.id, customerId));
    if (!row) throw toolError(`No customer ${customerId}. Use list_customers to find ids.`);
    const orders = enrichOrders(data, project(data)).filter(o => o.customerId === customerId);
    return {
      id: row.id,
      name: row.name,
      tier: row.tier,
      customerSince: row.customerSince,
      lifetimeRevenue: row.lifetimeRevenue,
      marginPct: row.marginPct,
      contact: { name: row.contactName, phone: row.phone, email: row.email, preferredChannel: row.preferredChannel },
      notes: row.notes,
      openOrders: orders.map(riskRow),
      priorityScore: customerScores(data).get(customerId) ?? null,
      dataVersion: data.settings.dataVersion,
    };
  },
});

export const listCustomersTool = defineTool("list_customers", {
  description: "Customers with tier, tenure, margin, priority score and how many of their open orders are at risk. Filter by tier or by having orders at risk. Paginated.",
  step: "Looking at customers",
  async run(input, t) {
    const data = await t.data();
    const scores = customerScores(data);
    const projection = project(data);
    const items = data.customers
      .map(c => {
        const mine = projection.filter(p => p.customerId === c.id && !p.forecast);
        return {
          id: c.id,
          name: c.name,
          tier: c.tier,
          customerSince: c.customerSince,
          marginPct: c.marginPct,
          openOrders: mine.length,
          ordersAtRisk: mine.filter(p => p.atRisk).length,
          score: scores.get(c.id)?.total ?? null,
        };
      })
      .filter(c => (!input.tier || c.tier === input.tier) && (input.hasOrdersAtRisk === undefined || (c.ordersAtRisk > 0) === input.hasOrdersAtRisk))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return { ...page(items, input.cursor, input.limit), dataVersion: data.settings.dataVersion };
  },
});

export const findEmployeesTool = defineTool("find_employees", {
  description: "Employees who can do a job: role, location, on shift or not, skills, and open task count. Filter by role, location, shift or skill. Use before assigning work.",
  step: "Finding who can do it",
  async run(input, t) {
    const data = await t.data();
    requireLocation(data, input.locationId);
    const n = names(data);
    const rows = await t.db.select().from(employeesTable).orderBy(asc(employeesTable.id));
    const open = await t.db
      .select({ assigneeId: tasks.assigneeId, n: count() })
      .from(tasks)
      .where(notInArray(tasks.status, ["done", "cancelled"]))
      .groupBy(tasks.assigneeId);
    const openBy = new Map(open.map(o => [o.assigneeId, Number(o.n)]));
    const skill = input.skill?.toLowerCase();
    const items = rows
      .filter(e => (!input.role || e.role === input.role) && (!input.locationId || e.locationId === input.locationId) && (input.onShift === undefined || e.onShift === input.onShift))
      .filter(e => !skill || e.skills.some(s => s.toLowerCase().includes(skill)))
      .map(e => ({ id: e.id, name: e.name, role: e.role, locationId: e.locationId, location: e.locationId ? n.location.get(e.locationId) ?? e.locationId : null, onShift: e.onShift, skills: e.skills, openTasks: openBy.get(e.id) ?? 0 }));
    return page(items, undefined, 50);
  },
});

export const listVehiclesTool = defineTool("list_vehicles", {
  description: "Vehicles with kind, capacity in units, current location, status (available, in transit, maintenance), driver, and the shipments they carry.",
  step: "Checking vehicles",
  async run(input, t) {
    const data = await t.data();
    requireLocation(data, input.locationId);
    const n = names(data);
    const items = data.vehicles
      .filter(v => (!input.status || v.status === input.status) && (!input.locationId || v.currentLocationId === input.locationId))
      .map(v => {
        const load = data.shipments.filter(s => s.vehicleId === v.id && (s.status === "scheduled" || s.status === "in_transit"));
        return {
          id: v.id,
          kind: v.kind,
          capacityUnits: v.capacityUnits,
          location: v.currentLocationId ? n.location.get(v.currentLocationId) ?? v.currentLocationId : null,
          status: v.status,
          driver: v.driverEmployeeId ? { id: v.driverEmployeeId, name: n.employee.get(v.driverEmployeeId) ?? v.driverEmployeeId } : null,
          load: load.map(s => ({ shipmentId: s.id, units: s.units, to: n.location.get(s.destinationLocationId) ?? s.destinationLocationId, eta: s.eta, etaLabel: timeLabel(s.eta) })),
          loadUnits: load.reduce((sum, s) => sum + s.units, 0),
        };
      });
    return page(items, undefined, 50);
  },
});

export const getDecisionsTool = defineTool("get_decisions", {
  description: "Past decisions: plan recommendations with status (draft, approved, rejected, stale, superseded), who decided and why, and the tasks they created with their status.",
  step: "Checking past decisions",
  async run(input, t) {
    const data = await t.data();
    const n = names(data);
    const limit = Math.min(input.limit ?? 10, 50);
    const recs = await t.db
      .select()
      .from(recommendations)
      .where(input.disruptionId ? eq(recommendations.disruptionId, input.disruptionId) : undefined)
      .orderBy(desc(recommendations.createdAt))
      .limit(limit);
    const taskRows = recs.length ? await t.db.select().from(tasks).where(inArray(tasks.recommendationId, recs.map(r => r.id))) : [];
    return {
      recommendations: recs.map(r => ({
        recommendationId: r.id,
        title: r.title,
        strategy: r.strategy,
        status: r.status,
        revision: r.currentRevision,
        decidedBy: r.decidedBy ? n.employee.get(r.decidedBy) ?? r.decidedBy : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        rejectReason: r.rejectReason,
        dataVersion: r.dataVersion,
        tasks: taskRows.filter(x => x.recommendationId === r.id).map(x => ({ taskId: x.id, title: x.title, assignee: n.employee.get(x.assigneeId) ?? x.assigneeId, status: x.status, blockedReason: x.blockedReason })),
      })),
      dataVersion: data.settings.dataVersion,
    };
  },
});

export const listDisruptionsTool = defineTool("list_disruptions", {
  description: "Recorded disruptions with type, the affected entity, window, status, when recorded, and a summary of the data changes they made.",
  step: "Checking disruptions",
  async run(input, t) {
    const rows = await t.db
      .select()
      .from(disruptions)
      .where(input.status ? eq(disruptions.status, input.status) : undefined)
      .orderBy(desc(disruptions.createdAt))
      .limit(20);
    const effects = rows.length
      ? await t.db.select({ disruptionId: disruptionEffects.disruptionId, tableName: disruptionEffects.tableName, n: count() }).from(disruptionEffects).where(inArray(disruptionEffects.disruptionId, rows.map(r => r.id))).groupBy(disruptionEffects.disruptionId, disruptionEffects.tableName)
      : [];
    return {
      items: rows.map(d => ({
        id: d.id,
        title: d.title,
        type: d.type,
        entity: `${d.entityType} ${d.entityId}`,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        window: `${timeLabel(d.startsAt)} – ${timeLabel(d.endsAt)}`,
        status: d.status,
        recordedAt: d.createdAt.toISOString(),
        effects: effects.filter(e => e.disruptionId === d.id).map(e => `${Number(e.n)} ${e.tableName} change${Number(e.n) === 1 ? "" : "s"}`).join(", ") || "none",
      })),
      total: rows.length,
    };
  },
});

export const READ_TOOLS: PlannerTool[] = [
  getRiskOverviewTool, listOrdersTool, getOrderTool, getInventoryTool, getStockTimelineTool, listSuppliersTool, listOptionsTool,
  getCustomerTool, listCustomersTool, findEmployeesTool, listVehiclesTool, getDecisionsTool, listDisruptionsTool,
] as PlannerTool[];


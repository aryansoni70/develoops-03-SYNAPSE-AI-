import { asc, eq, sql } from "drizzle-orm";
import type { OpsData, Settings } from "@sto/shared";
import type { DbOrTx } from "./client.ts";
import * as t from "./schema.ts";

export const SETTINGS_ID = "default";

export async function loadSettings(db: DbOrTx): Promise<Settings> {
  const [row] = await db.select().from(t.settings).where(eq(t.settings.id, SETTINGS_ID));
  if (!row) throw new Error("No settings row. Run `pnpm db:setup`.");
  return {
    companyName: row.companyName, timezone: row.timezone, horizonStart: row.horizonStart, horizonDays: row.horizonDays,
    disruptionBudget: row.disruptionBudget, defaultStrategy: row.defaultStrategy, priorityWeights: row.priorityWeights,
    dataVersion: row.dataVersion,
  };
}

/** Everything the engine needs, in one round of queries. */
export async function loadOpsData(db: DbOrTx): Promise<OpsData> {
  const [settings, products, locations, inventory, suppliers, shipments, options, customers, orders, employees, vehicles, forecast] = await Promise.all([
    loadSettings(db),
    db.select().from(t.products).orderBy(asc(t.products.id)),
    db.select().from(t.locations).orderBy(asc(t.locations.id)),
    db.select().from(t.inventory),
    db.select().from(t.suppliers).orderBy(asc(t.suppliers.id)),
    db.select().from(t.inboundShipments).orderBy(asc(t.inboundShipments.eta), asc(t.inboundShipments.id)),
    db.select().from(t.options).orderBy(asc(t.options.id)),
    db.select().from(t.customers).orderBy(asc(t.customers.id)),
    db.select().from(t.orders).orderBy(asc(t.orders.due), asc(t.orders.id)),
    db.select().from(t.employees).orderBy(asc(t.employees.id)),
    db.select().from(t.vehicles).orderBy(asc(t.vehicles.id)),
    db.select().from(t.forecastDemand),
  ]);
  return {
    settings,
    products: products.map(p => ({ id: p.id, sku: p.sku, name: p.name, unit: p.unit, unitCost: p.unitCost, unitPrice: p.unitPrice, category: p.category })),
    locations: locations.map(l => ({ id: l.id, name: l.name, kind: l.kind, city: l.city })),
    inventory: inventory.map(i => ({ locationId: i.locationId, productId: i.productId, onHand: i.onHand, reserved: i.reserved, safetyStock: i.safetyStock })),
    suppliers: suppliers.map(s => ({ id: s.id, name: s.name, kind: s.kind, status: s.status })),
    shipments: shipments.map(s => ({
      id: s.id, supplierId: s.supplierId, sourceLocationId: s.sourceLocationId, productId: s.productId, destinationLocationId: s.destinationLocationId,
      units: s.units, dispatchAt: s.dispatchAt, eta: s.eta, status: s.status, vehicleId: s.vehicleId, origin: s.origin, optionId: s.optionId, cost: s.cost,
    })),
    options: options.map(o => ({
      id: o.id, kind: o.kind, productId: o.productId, sourceLocationId: o.sourceLocationId, supplierId: o.supplierId, shipmentId: o.shipmentId,
      destinations: o.destinations, capacity: o.capacity, eta: o.eta, costPerUnit: o.costPerUnit, vehicleId: o.vehicleId, validUntil: o.validUntil,
    })),
    customers: customers.map(c => ({ id: c.id, name: c.name, tier: c.tier, customerSince: c.customerSince, marginPct: c.marginPct })),
    orders: orders.map(o => ({
      id: o.id, customerId: o.customerId, productId: o.productId, locationId: o.locationId, units: o.units, due: o.due,
      unitPrice: o.unitPrice, latePenaltyPerDay: o.latePenaltyPerDay, locked: o.locked, status: o.status,
    })),
    employees: employees.map(e => ({ id: e.id, name: e.name, role: e.role, locationId: e.locationId, onShift: e.onShift })),
    vehicles: vehicles.map(v => ({ id: v.id, kind: v.kind, capacityUnits: v.capacityUnits, currentLocationId: v.currentLocationId, status: v.status, driverEmployeeId: v.driverEmployeeId })),
    forecast: forecast.map(f => ({ locationId: f.locationId, productId: f.productId, date: f.date, units: f.units })),
  };
}

/** Every operational write bumps the version, so cards computed on older data become stale. */
export async function bumpDataVersion(db: DbOrTx): Promise<number> {
  const [row] = await db.update(t.settings)
    .set({ dataVersion: sql`${t.settings.dataVersion} + 1`, updatedAt: new Date() })
    .where(eq(t.settings.id, SETTINGS_ID))
    .returning({ v: t.settings.dataVersion });
  return row?.v ?? 0;
}

export async function audit(
  db: DbOrTx,
  entry: { actorId: string | null; action: string; entityType: string; entityId: string; before?: unknown; after?: unknown },
): Promise<void> {
  await db.insert(t.auditLog).values({ ...entry, before: entry.before ?? null, after: entry.after ?? null });
}

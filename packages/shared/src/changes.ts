import { addHours } from "./time.ts";
import type { OpsData } from "./types.ts";

/** One what-if or disruption change, applied to a copy of the data. */
export type ChangeKind =
  | "order_due"
  | "order_units"
  | "order_locked"
  | "option_eta"
  | "option_capacity"
  | "option_cost"
  | "budget"
  | "shipment_delay"
  | "supplier_capacity_pct"
  | "supplier_shutdown"
  | "stock_adjust"
  | "staff_on_shift";

export interface DataChange {
  kind: ChangeKind;
  /** Row id: order, option, shipment, supplier, employee, or `locationId:productId` for stock. */
  id?: string;
  value: string | number | boolean;
  /** For supplier_shutdown / supplier_capacity_pct: the window. Defaults to the planning horizon. */
  startsAt?: string;
  endsAt?: string;
}

/** A recorded column change, so a disruption can be reverted exactly. */
export interface Effect {
  table: "inbound_shipments" | "options" | "inventory" | "orders" | "settings" | "employees" | "suppliers";
  rowId: string;
  column: string;
  before: unknown;
  after: unknown;
}

export const DISRUPTION_TYPES = [
  "supplier_shutdown",
  "supplier_capacity",
  "shipment_delay",
  "quality_reject",
  "location_outage",
  "demand_spike",
  "order_change",
  "budget_cut",
  "option_change",
  "staff_unavailable",
] as const;
export type DisruptionType = (typeof DISRUPTION_TYPES)[number];

export interface DisruptionInput {
  type: DisruptionType;
  entityType: string;
  entityId: string;
  startsAt: string;
  endsAt: string;
  magnitude: Record<string, number | string>;
}

const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);

/** The column changes a disruption makes to current data. Pure: it does not apply them. */
export function disruptionEffects(data: OpsData, d: DisruptionInput): Effect[] {
  const effects: Effect[] = [];
  const inWindow = (t: string) => t >= d.startsAt && t < d.endsAt;
  switch (d.type) {
    case "supplier_shutdown": {
      const supplier = data.suppliers.find(s => s.id === d.entityId);
      if (!supplier) throw new Error(`No supplier ${d.entityId}.`);
      effects.push({ table: "suppliers", rowId: supplier.id, column: "status", before: supplier.status, after: "paused" });
      for (const s of data.shipments) {
        if (s.supplierId === supplier.id && s.status === "scheduled" && inWindow(s.dispatchAt)) {
          effects.push({ table: "inbound_shipments", rowId: s.id, column: "status", before: s.status, after: "cancelled" });
        }
      }
      break;
    }
    case "supplier_capacity": {
      const pct = num(d.magnitude.pct, 100);
      for (const s of data.shipments) {
        if (s.supplierId === d.entityId && s.status === "scheduled" && inWindow(s.dispatchAt)) {
          effects.push({ table: "inbound_shipments", rowId: s.id, column: "units", before: s.units, after: Math.floor((s.units * pct) / 100) });
        }
      }
      for (const o of data.options) {
        if (o.supplierId === d.entityId) effects.push({ table: "options", rowId: o.id, column: "capacity", before: o.capacity, after: Math.floor((o.capacity * pct) / 100) });
      }
      break;
    }
    case "shipment_delay":
    case "option_change": {
      const hours = num(d.magnitude.hours);
      if (d.entityType === "option") {
        const option = data.options.find(o => o.id === d.entityId);
        if (!option) throw new Error(`No option ${d.entityId}.`);
        if (hours) effects.push({ table: "options", rowId: option.id, column: "eta", before: option.eta, after: addHours(option.eta, hours) });
        if (d.magnitude.costPerUnit !== undefined) effects.push({ table: "options", rowId: option.id, column: "costPerUnit", before: option.costPerUnit, after: num(d.magnitude.costPerUnit) });
        if (d.magnitude.capacity !== undefined) effects.push({ table: "options", rowId: option.id, column: "capacity", before: option.capacity, after: num(d.magnitude.capacity) });
      } else {
        const shipment = data.shipments.find(s => s.id === d.entityId);
        if (!shipment) throw new Error(`No shipment ${d.entityId}.`);
        effects.push({ table: "inbound_shipments", rowId: shipment.id, column: "eta", before: shipment.eta, after: addHours(shipment.eta, hours) });
      }
      break;
    }
    case "quality_reject": {
      const [locationId, productId] = d.entityId.split(":");
      const row = data.inventory.find(i => i.locationId === locationId && i.productId === productId);
      if (!row) throw new Error(`No stock row ${d.entityId}.`);
      const units = num(d.magnitude.units);
      effects.push({ table: "inventory", rowId: d.entityId, column: "onHand", before: row.onHand, after: Math.max(0, row.onHand + (units > 0 ? -units : units)) });
      break;
    }
    case "location_outage": {
      for (const row of data.inventory.filter(i => i.locationId === d.entityId)) {
        effects.push({ table: "inventory", rowId: `${row.locationId}:${row.productId}`, column: "onHand", before: row.onHand, after: 0 });
      }
      break;
    }
    case "order_change": {
      const order = data.orders.find(o => o.id === d.entityId);
      if (!order) throw new Error(`No order ${d.entityId}.`);
      if (typeof d.magnitude.due === "string") effects.push({ table: "orders", rowId: order.id, column: "due", before: order.due, after: d.magnitude.due });
      if (d.magnitude.hours !== undefined) effects.push({ table: "orders", rowId: order.id, column: "due", before: order.due, after: addHours(order.due, num(d.magnitude.hours)) });
      if (d.magnitude.units !== undefined) effects.push({ table: "orders", rowId: order.id, column: "units", before: order.units, after: num(d.magnitude.units) });
      break;
    }
    case "budget_cut": {
      effects.push({ table: "settings", rowId: "default", column: "disruptionBudget", before: data.settings.disruptionBudget, after: num(d.magnitude.budget, data.settings.disruptionBudget) });
      break;
    }
    case "staff_unavailable": {
      const person = data.employees.find(e => e.id === d.entityId);
      if (!person) throw new Error(`No employee ${d.entityId}.`);
      effects.push({ table: "employees", rowId: person.id, column: "onShift", before: person.onShift, after: false });
      break;
    }
    case "demand_spike":
      // A new order is added through the Orders table or import; nothing to change here.
      break;
  }
  return effects;
}

/** Apply recorded effects to a copy of the data (the DB service applies the same effects to rows). */
export function applyEffects(data: OpsData, effects: Effect[], direction: "forward" | "revert" = "forward"): OpsData {
  const next: OpsData = structuredClone(data);
  for (const e of effects) {
    const value = direction === "forward" ? e.after : e.before;
    const set = (row: object | undefined) => {
      if (row) (row as Record<string, unknown>)[e.column] = value;
    };
    switch (e.table) {
      case "inbound_shipments": set(next.shipments.find(s => s.id === e.rowId)); break;
      case "options": set(next.options.find(o => o.id === e.rowId)); break;
      case "orders": set(next.orders.find(o => o.id === e.rowId)); break;
      case "employees": set(next.employees.find(x => x.id === e.rowId)); break;
      case "suppliers": set(next.suppliers.find(x => x.id === e.rowId)); break;
      case "settings": set(next.settings); break;
      case "inventory": {
        const [l, p] = e.rowId.split(":");
        set(next.inventory.find(i => i.locationId === l && i.productId === p));
        break;
      }
    }
  }
  return next;
}

/** Turn a what-if change into effects on the current data. */
export function changeEffects(data: OpsData, change: DataChange): Effect[] {
  const id = change.id ?? "";
  const value = change.value;
  const find = <T extends { id: string }>(rows: T[], what: string) => {
    const row = rows.find(r => r.id === id);
    if (!row) throw new Error(`No ${what} ${id}.`);
    return row;
  };
  switch (change.kind) {
    case "order_due": {
      const o = find(data.orders, "order");
      return [{ table: "orders", rowId: o.id, column: "due", before: o.due, after: String(value) }];
    }
    case "order_units": {
      const o = find(data.orders, "order");
      return [{ table: "orders", rowId: o.id, column: "units", before: o.units, after: num(value) }];
    }
    case "order_locked": {
      const o = find(data.orders, "order");
      return [{ table: "orders", rowId: o.id, column: "locked", before: o.locked, after: Boolean(value) }];
    }
    case "option_eta": {
      const o = find(data.options, "option");
      return [{ table: "options", rowId: o.id, column: "eta", before: o.eta, after: typeof value === "number" ? addHours(o.eta, value) : String(value) }];
    }
    case "option_capacity": {
      const o = find(data.options, "option");
      return [{ table: "options", rowId: o.id, column: "capacity", before: o.capacity, after: num(value) }];
    }
    case "option_cost": {
      const o = find(data.options, "option");
      return [{ table: "options", rowId: o.id, column: "costPerUnit", before: o.costPerUnit, after: num(value) }];
    }
    case "budget":
      return [{ table: "settings", rowId: "default", column: "disruptionBudget", before: data.settings.disruptionBudget, after: num(value) }];
    case "shipment_delay": {
      const option = data.options.find(o => o.id === id);
      if (option) return [{ table: "options", rowId: option.id, column: "eta", before: option.eta, after: addHours(option.eta, num(value)) }];
      const s = find(data.shipments, "shipment or option");
      return [{ table: "inbound_shipments", rowId: s.id, column: "eta", before: s.eta, after: addHours(s.eta, num(value)) }];
    }
    case "staff_on_shift": {
      const e = find(data.employees, "employee");
      return [{ table: "employees", rowId: e.id, column: "onShift", before: e.onShift, after: Boolean(value) }];
    }
    case "stock_adjust":
      return disruptionEffects(data, { type: "quality_reject", entityType: "inventory", entityId: id, startsAt: "", endsAt: "", magnitude: { units: -num(value) } }).map(e => ({ ...e, after: Math.max(0, (e.before as number) + num(value)) }));
    case "supplier_capacity_pct":
    case "supplier_shutdown": {
      const start = change.startsAt ?? `${data.settings.horizonStart}T00:00`;
      const end = change.endsAt ?? addHours(start, (change.kind === "supplier_shutdown" && num(value) > 0 ? num(value) : data.settings.horizonDays) * 24);
      return disruptionEffects(data, {
        type: change.kind === "supplier_shutdown" ? "supplier_shutdown" : "supplier_capacity",
        entityType: "supplier", entityId: id, startsAt: start, endsAt: end, magnitude: { pct: num(value) },
      });
    }
  }
}

/** Apply several what-if changes to a copy. Never touches the database. */
export function applyChanges(data: OpsData, changes: DataChange[]): OpsData {
  let next = data;
  for (const change of changes) next = applyEffects(next, changeEffects(next, change));
  return next;
}

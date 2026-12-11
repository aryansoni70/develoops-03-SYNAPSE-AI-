/**
 * The demo seed: the starter's "Seven Days Without a Supplier" scenario (data/pickups.json)
 * extended with customers, suppliers, staff and vehicles (docs/04-data-model.md#seed-data).
 * Keep it this small. This file is the only place seed facts live.
 */
import type { OpsData } from "@sto/shared";
import starter from "../../../../data/pickups.json" with { type: "json" };

interface StarterOrder { id: string; location: string; units: number; due: string }
interface StarterDelivery { id: string; location: string; units: number; dispatch: string; eta: string; status: string }
interface StarterQuote { id: string; kind: string; source: string; destinations: string[]; capacity: number; eta: string; costPerUnit: number }
interface StarterLocation { id: string; name: string; stock: number; kind: "shop" | "warehouse" }
const scenario = starter as unknown as {
  start: string; days: number; budget: number; product: string;
  locations: StarterLocation[]; orders: StarterOrder[]; deliveries: StarterDelivery[]; quotes: StarterQuote[];
};

export const SEED_PRODUCT = {
  id: "P-USBC-1M", sku: "USBC-1M", name: scenario.product, unit: "pcs", unitCost: 60, unitPrice: 150, category: "Cables",
};

export const SEED_SETTINGS = {
  companyName: "Indore Cable Retail",
  timezone: "Asia/Kolkata",
  horizonStart: scenario.start,
  horizonDays: scenario.days,
  disruptionBudget: scenario.budget,
  defaultStrategy: "customer-priority" as const,
  priorityWeights: { tier: 3, tenure: 1, margin: 2, value: 1, penalty: 1.5, locked: 100 },
  dataVersion: 1,
};

export const SEED_LOCATIONS = scenario.locations.map(l => ({
  id: l.id, name: l.name, kind: l.kind, city: "Indore",
  address: l.kind === "warehouse" ? "Sanwer Road Industrial Area, Indore" : `${l.name.replace(" shop", "")}, Indore`,
}));

export const SEED_INVENTORY = scenario.locations.map(l => ({
  locationId: l.id, productId: SEED_PRODUCT.id, onHand: l.stock, reserved: 0, safetyStock: l.kind === "warehouse" ? 0 : 2,
}));

export const SEED_SUPPLIERS = [
  { id: "S-CCS", name: "Central Cable Supply", kind: "primary" as const, contactName: "Vikram Sethi", phone: "+91 98260 11001", email: "orders@centralcable.example.com", city: "Indore", reliability: 0.92, status: "active" as const, notes: "Primary supplier. Daily dispatch 08:00." },
  { id: "S-PEW", name: "Palasia Electrical Wholesale", kind: "backup" as const, contactName: "Meena Arora", phone: "+91 98260 22002", email: "sales@palasia.example.com", city: "Indore", reliability: 0.85, status: "active" as const, notes: "Backup. Delivers by van." },
  { id: "S-MKT", name: "Malwa Kabel Traders", kind: "backup" as const, contactName: "Harish Malviya", phone: "+91 98260 33003", email: "malwa@kabel.example.com", city: "Ujjain", reliability: 0.78, status: "active" as const, notes: "Backup. Slower and cheaper." },
];

export const SEED_SUPPLIER_PRODUCTS = [
  { supplierId: "S-CCS", productId: SEED_PRODUCT.id, unitCost: 60, leadTimeHours: 3, capacityPerDay: 40, minOrderQty: 10, destinations: ["rau", "vijay"] },
  { supplierId: "S-PEW", productId: SEED_PRODUCT.id, unitCost: 100, leadTimeHours: 18, capacityPerDay: 24, minOrderQty: 1, destinations: ["rau", "vijay"] },
  { supplierId: "S-MKT", productId: SEED_PRODUCT.id, unitCost: 90, leadTimeHours: 48, capacityPerDay: 10, minOrderQty: 1, destinations: ["rau", "vijay"] },
];

export const SEED_SHIPMENTS = scenario.deliveries.map(d => ({
  id: d.id, supplierId: "S-CCS", sourceLocationId: null, productId: SEED_PRODUCT.id, destinationLocationId: d.location,
  units: d.units, dispatchAt: d.dispatch, eta: d.eta, status: "scheduled" as const,
  vehicleId: d.id === "PO-462" ? "MP09-CD-5678" : null, origin: "plan" as const, optionId: null, cost: 0,
}));

export const SEED_OPTIONS = [
  ...scenario.quotes.map(q => ({
    id: q.id,
    kind: q.kind === "warehouse transfer" ? ("warehouse_transfer" as const) : ("backup_supplier" as const),
    productId: SEED_PRODUCT.id,
    sourceLocationId: q.kind === "warehouse transfer" ? q.source : null,
    supplierId: q.kind === "warehouse transfer" ? null : "S-PEW",
    shipmentId: null,
    destinations: q.destinations,
    capacity: q.capacity,
    eta: q.eta,
    costPerUnit: q.costPerUnit,
    vehicleId: q.kind === "warehouse transfer" ? "MP09-AB-1234" : null,
    validUntil: null,
    notes: q.kind === "warehouse transfer" ? "Van from the warehouse" : "Backup van from Palasia",
  })),
  {
    id: "Q-31", kind: "backup_supplier" as const, productId: SEED_PRODUCT.id, sourceLocationId: null, supplierId: "S-MKT", shipmentId: null,
    destinations: ["rau", "vijay"], capacity: 10, eta: "2027-03-27T09:00", costPerUnit: 30, vehicleId: null, validUntil: null, notes: "Malwa truck, slower and cheaper",
  },
];

const CUSTOMER_BY_ORDER: Record<string, { id: string; name: string; tier: "strategic" | "key" | "standard"; since: string; revenue: number; margin: number; contact: string; phone: string; channel: "phone" | "email"; notes: string; penalty: number }> = {
  "PU-214": { id: "C-SHARMA", name: "Sharma Electronics", tier: "standard", since: "2022-06-01", revenue: 48000, margin: 15, contact: "Anil Sharma", phone: "+91 97520 10001", channel: "phone", notes: "", penalty: 0 },
  "PU-215": { id: "C-VERMA", name: "Verma Mobile Point", tier: "key", since: "2019-02-15", revenue: 210000, margin: 18, contact: "Sunil Verma", phone: "+91 97520 10002", channel: "phone", notes: "", penalty: 0 },
  "PU-216": { id: "C-RAHUL", name: "Rahul Industries", tier: "strategic", since: "2016-04-01", revenue: 960000, margin: 22, contact: "Rahul Jain", phone: "+91 98260 00010", channel: "phone", notes: "Oldest account.", penalty: 0 },
  "PU-217": { id: "C-NISHA", name: "Nisha Traders", tier: "standard", since: "2023-09-10", revenue: 32000, margin: 14, contact: "Nisha Gupta", phone: "+91 97520 10004", channel: "email", notes: "", penalty: 0 },
  "PU-218": { id: "C-GUPTA", name: "Gupta Telecom", tier: "key", since: "2020-11-20", revenue: 380000, margin: 17, contact: "Rakesh Gupta", phone: "+91 97520 10005", channel: "phone", notes: "Contract has a late penalty.", penalty: 200 },
  "PU-219": { id: "C-ITH", name: "Indore Tech Hub", tier: "standard", since: "2021-01-05", revenue: 540000, margin: 12, contact: "Mr. Patel", phone: "+91 97000 00022", channel: "phone", notes: "Large repeat buyer.", penalty: 0 },
};

export const SEED_CUSTOMERS = Object.values(CUSTOMER_BY_ORDER).map(c => ({
  id: c.id, name: c.name, tier: c.tier, customerSince: c.since, lifetimeRevenue: c.revenue, marginPct: c.margin,
  contactName: c.contact, phone: c.phone, email: `${c.id.slice(2).toLowerCase()}@example.com`, preferredChannel: c.channel, notes: c.notes,
}));

export const SEED_ORDERS = scenario.orders.map(o => ({
  id: o.id, customerId: CUSTOMER_BY_ORDER[o.id]!.id, productId: SEED_PRODUCT.id, locationId: o.location, units: o.units, due: o.due,
  unitPrice: SEED_PRODUCT.unitPrice, latePenaltyPerDay: CUSTOMER_BY_ORDER[o.id]!.penalty, kind: "pickup" as const, locked: false,
  status: "open" as const, notes: "",
}));

export const SEED_EMPLOYEES = [
  { id: "E-AARAV", name: "Aarav Mehta", role: "manager" as const, locationId: "depot", phone: "+91 90000 00001", onShift: true, skills: ["planning"] },
  { id: "E-NEHA", name: "Neha Joshi", role: "purchasing" as const, locationId: "depot", phone: "+91 90000 00002", onShift: true, skills: ["purchasing"] },
  { id: "E-IMRAN", name: "Imran Khan", role: "warehouse_supervisor" as const, locationId: "depot", phone: "+91 90000 00003", onShift: true, skills: ["dispatch", "forklift"] },
  { id: "E-SURESH", name: "Suresh Yadav", role: "driver" as const, locationId: "depot", phone: "+91 90000 00004", onShift: true, skills: ["van"] },
  { id: "E-PRIYA", name: "Priya Sharma", role: "shop_staff" as const, locationId: "rau", phone: "+91 90000 00005", onShift: true, skills: ["counter"] },
  { id: "E-KARAN", name: "Karan Verma", role: "shop_staff" as const, locationId: "vijay", phone: "+91 90000 00006", onShift: true, skills: ["counter"] },
  { id: "E-DEEPAK", name: "Deepak Rao", role: "warehouse_supervisor" as const, locationId: "depot", phone: "+91 90000 00007", onShift: false, skills: ["dispatch"] },
].map(e => ({ ...e, email: `${e.name.split(" ")[0]!.toLowerCase()}@example.com` }));

export const SEED_VEHICLES = [
  { id: "MP09-AB-1234", kind: "van" as const, capacityUnits: 60, currentLocationId: "depot", status: "available" as const, driverEmployeeId: "E-SURESH" },
  { id: "MP09-CD-5678", kind: "truck" as const, capacityUnits: 200, currentLocationId: null, status: "in_transit" as const, driverEmployeeId: null },
];

/** The seed as the engine sees it (for tests and for a fresh database). */
export function seedOpsData(): OpsData {
  return structuredClone({
    settings: SEED_SETTINGS,
    products: [SEED_PRODUCT],
    locations: SEED_LOCATIONS.map(({ address: _a, ...l }) => l),
    inventory: SEED_INVENTORY,
    suppliers: SEED_SUPPLIERS.map(s => ({ id: s.id, name: s.name, kind: s.kind, status: s.status })),
    shipments: SEED_SHIPMENTS,
    options: SEED_OPTIONS.map(({ notes: _n, ...o }) => o),
    customers: SEED_CUSTOMERS.map(c => ({ id: c.id, name: c.name, tier: c.tier, customerSince: c.customerSince, marginPct: c.marginPct })),
    orders: SEED_ORDERS.map(({ kind: _k, notes: _n, ...o }) => o),
    employees: SEED_EMPLOYEES.map(e => ({ id: e.id, name: e.name, role: e.role, locationId: e.locationId, onShift: e.onShift })),
    vehicles: SEED_VEHICLES,
    forecast: [],
  });
}

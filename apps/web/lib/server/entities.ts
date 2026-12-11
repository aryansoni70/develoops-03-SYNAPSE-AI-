import "server-only";
import { z } from "zod";
import { and, asc, customers, employees, eq, getDb, inboundShipments, inventory, options, orders, products, suppliers, vehicles, type Tx } from "@sto/db";
import { isLocalTime, type EmployeeRole } from "@sto/shared";
import { badRequest, notFound } from "@/lib/http";
import { auditWrite, operationalWrite } from "./writes";

const localTime = z.string().refine(isLocalTime, "Use local time like 2027-03-26T12:00");
const nonNegInt = z.coerce.number().int().min(0);

/**
 * The data tabs. Each entity lists its rows and accepts a patch of the fields the demo edits.
 * Inventory rows are keyed "locationId:productId".
 */
export const ENTITIES = {
  orders: {
    table: orders,
    roles: ["manager"] as EmployeeRole[],
    patch: z.object({
      due: localTime, units: z.coerce.number().int().min(1), locked: z.boolean(),
      status: z.enum(["open", "fulfilled", "cancelled"]), notes: z.string().max(500).nullable(),
      latePenaltyPerDay: nonNegInt, unitPrice: nonNegInt,
    }).partial().strict(),
  },
  options: {
    table: options,
    roles: ["manager", "purchasing"] as EmployeeRole[],
    patch: z.object({ eta: localTime, capacity: nonNegInt, costPerUnit: nonNegInt, notes: z.string().max(500).nullable(), validUntil: localTime.nullable() }).partial().strict(),
  },
  customers: {
    table: customers,
    roles: ["manager"] as EmployeeRole[],
    patch: z.object({
      name: z.string().min(1).max(120), tier: z.enum(["strategic", "key", "standard"]), customerSince: z.string().regex(/^\d{4}(-\d{2}-\d{2})?$/),
      lifetimeRevenue: nonNegInt, marginPct: z.coerce.number().int().min(0).max(100), contactName: z.string().max(120).nullable(),
      phone: z.string().max(40).nullable(), email: z.string().email().nullable(), preferredChannel: z.enum(["phone", "email"]), notes: z.string().max(500).nullable(),
    }).partial().strict(),
  },
  suppliers: {
    table: suppliers,
    roles: ["manager", "purchasing"] as EmployeeRole[],
    patch: z.object({
      status: z.enum(["active", "paused", "blocked"]), contactName: z.string().max(120).nullable(), phone: z.string().max(40).nullable(),
      email: z.string().email().nullable(), reliability: z.coerce.number().min(0).max(1).nullable(), notes: z.string().max(500).nullable(),
    }).partial().strict(),
  },
  vehicles: {
    table: vehicles,
    roles: ["manager"] as EmployeeRole[],
    patch: z.object({
      status: z.enum(["available", "in_transit", "maintenance"]), currentLocationId: z.string().nullable(),
      capacityUnits: nonNegInt, driverEmployeeId: z.string().nullable(),
    }).partial().strict(),
  },
  employees: {
    table: employees,
    roles: ["manager"] as EmployeeRole[],
    patch: z.object({ onShift: z.boolean(), phone: z.string().max(40).nullable(), email: z.string().email().nullable(), locationId: z.string().nullable() }).partial().strict(),
  },
  shipments: {
    table: inboundShipments,
    roles: ["manager", "purchasing"] as EmployeeRole[],
    patch: z.object({ eta: localTime, units: nonNegInt, status: z.enum(["scheduled", "in_transit", "received", "cancelled"]) }).partial().strict(),
  },
} as const;

export const INVENTORY_PATCH = z.object({ onHand: nonNegInt, reserved: nonNegInt, safetyStock: nonNegInt }).partial().strict();
export type EntityName = keyof typeof ENTITIES | "inventory";
export const ENTITY_NAMES: EntityName[] = [...(Object.keys(ENTITIES) as (keyof typeof ENTITIES)[]), "inventory"];

export function isEntityName(name: string): name is EntityName {
  return (ENTITY_NAMES as string[]).includes(name);
}

export function entityRoles(name: EntityName): EmployeeRole[] {
  return name === "inventory" ? ["manager"] : ENTITIES[name].roles;
}

export async function listEntity(name: EntityName) {
  const db = await getDb();
  if (name === "inventory") return db.select().from(inventory).orderBy(asc(inventory.locationId), asc(inventory.productId));
  const table = ENTITIES[name].table;
  return db.select().from(table).orderBy(asc(table.id));
}

async function findRow(tx: Tx, name: EntityName, id: string): Promise<Record<string, unknown> | undefined> {
  if (name === "inventory") {
    const [locationId, productId] = id.split(":");
    if (!locationId || !productId) throw badRequest("Inventory ids look like locationId:productId");
    const [row] = await tx.select().from(inventory).where(and(eq(inventory.locationId, locationId), eq(inventory.productId, productId)));
    return row;
  }
  const table = ENTITIES[name].table;
  const [row] = await tx.select().from(table).where(eq(table.id, id));
  return row as Record<string, unknown> | undefined;
}

export async function patchEntity(name: EntityName, id: string, body: unknown, actorId: string) {
  const schema = name === "inventory" ? INVENTORY_PATCH : ENTITIES[name].patch;
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw badRequest(parsed.error.issues.map(i => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  const patch = parsed.data as Record<string, unknown>;
  if (!Object.keys(patch).length) throw badRequest("Nothing to change");

  return operationalWrite(actorId, `${name}.updated`, async tx => {
    const before = await findRow(tx, name, id);
    if (!before) throw notFound(`${name} ${id} not found`);
    if (name === "inventory") {
      const [locationId, productId] = id.split(":");
      const next = { ...before, ...patch } as { onHand: number; reserved: number };
      if (next.reserved > next.onHand) throw badRequest("Reserved cannot be more than on hand");
      await tx.update(inventory).set({ ...patch, updatedAt: new Date() }).where(and(eq(inventory.locationId, locationId!), eq(inventory.productId, productId!)));
    } else {
      const table = ENTITIES[name].table;
      await tx.update(table).set(patch as never).where(eq(table.id, id));
    }
    const changed = Object.fromEntries(Object.keys(patch).map(k => [k, before[k]]));
    await auditWrite(tx, actorId, `${name}.updated`, name, id, changed, patch);
    return { ...before, ...patch };
  });
}

export const createOrderSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9-]{2,24}$/).optional(),
  customerId: z.string().min(1), productId: z.string().min(1), locationId: z.string().min(1),
  units: z.coerce.number().int().min(1), due: localTime, unitPrice: nonNegInt.optional(),
  latePenaltyPerDay: nonNegInt.optional(), kind: z.enum(["pickup", "delivery"]).optional(), notes: z.string().max(500).optional(),
}).strict();

export async function createOrder(input: z.infer<typeof createOrderSchema>, actorId: string) {
  return operationalWrite(actorId, "orders.created", async tx => {
    const existing = await tx.select({ id: orders.id }).from(orders);
    const id = input.id ?? nextOrderId(existing.map(o => o.id));
    if (existing.some(o => o.id === id)) throw badRequest(`Order ${id} already exists`);
    const [customer] = await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, input.customerId));
    if (!customer) throw badRequest(`Unknown customer ${input.customerId}`);
    const [productRows] = await tx.select().from(products).where(eq(products.id, input.productId));
    if (!productRows) throw badRequest(`Unknown product ${input.productId}`);
    const row = {
      id, customerId: input.customerId, productId: input.productId, locationId: input.locationId, units: input.units, due: input.due,
      unitPrice: input.unitPrice ?? productRows.unitPrice, latePenaltyPerDay: input.latePenaltyPerDay ?? 0, kind: input.kind ?? "pickup",
      notes: input.notes ?? null,
    };
    await tx.insert(orders).values(row);
    await auditWrite(tx, actorId, "orders.created", "orders", id, null, row);
    return row;
  });
}

/** Next id in the existing prefix sequence, e.g. ORD-12 after ORD-11. */
export function nextOrderId(ids: string[]): string {
  let prefix = "ORD-";
  let max = 0;
  for (const id of ids) {
    const m = /^(.*?)(\d+)$/.exec(id);
    if (m && Number(m[2]) >= max) { max = Number(m[2]); prefix = m[1]!; }
  }
  return `${prefix}${max + 1}`;
}

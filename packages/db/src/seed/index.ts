import { sql } from "drizzle-orm";
import type { Db } from "../client.ts";
import * as t from "../schema.ts";
import * as seed from "./seed-data.ts";
import { SETTINGS_ID } from "../ops.ts";

export * from "./seed-data.ts";

const ALL_TABLES = [
  "agent_run_events", "agent_runs", "tool_artifacts", "messages", "conversations",
  "recommendation_revisions", "recommendations", "tasks", "notifications", "outbox", "audit_log", "imports",
  "disruption_effects", "disruptions",
  "inventory", "supplier_products", "inbound_shipments", "options", "orders", "forecast_demand",
  "customers", "vehicles", "employees", "suppliers", "locations", "products", "settings",
];

/** Wipe everything and write the seed. Used by `db:setup` on an empty database and by "Reset demo". */
export async function writeSeed(db: Db): Promise<void> {
  await db.transaction(async tx => {
    await tx.execute(sql.raw(`TRUNCATE ${ALL_TABLES.map(n => `"${n}"`).join(", ")} RESTART IDENTITY CASCADE`));
    await tx.insert(t.settings).values({ id: SETTINGS_ID, ...seed.SEED_SETTINGS });
    await tx.insert(t.products).values(seed.SEED_PRODUCT);
    await tx.insert(t.locations).values(seed.SEED_LOCATIONS);
    await tx.insert(t.inventory).values(seed.SEED_INVENTORY);
    await tx.insert(t.suppliers).values(seed.SEED_SUPPLIERS);
    await tx.insert(t.supplierProducts).values(seed.SEED_SUPPLIER_PRODUCTS);
    await tx.insert(t.inboundShipments).values(seed.SEED_SHIPMENTS);
    await tx.insert(t.options).values(seed.SEED_OPTIONS);
    await tx.insert(t.customers).values(seed.SEED_CUSTOMERS);
    await tx.insert(t.orders).values(seed.SEED_ORDERS);
    await tx.insert(t.employees).values(seed.SEED_EMPLOYEES);
    await tx.insert(t.vehicles).values(seed.SEED_VEHICLES);
  });
}

export async function isSeeded(db: Db): Promise<boolean> {
  const rows = await db.select({ id: t.settings.id }).from(t.settings).limit(1);
  return rows.length > 0;
}

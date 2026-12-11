import "server-only";
import { and, audit, bumpDataVersion, eq, getDb, inventory, inboundShipments, options, orders, employees, suppliers, settings, SETTINGS_ID, recommendations, type Db, type Tx } from "@sto/db";
import type { Effect } from "@sto/shared";

export interface WriteResult<T> {
  value: T;
  dataVersion: number;
  staleRecommendations: string[];
}

type AfterWriteHook = (info: { actorId: string | null; reason: string; staleRecommendations: string[] }) => void | Promise<void>;
/** On globalThis: dev bundling can load this module twice, and the registration must reach both. */
const hooks = globalThis as unknown as { stoAfterWriteHook?: AfterWriteHook };

/** `data.changed` trigger (registered by `events.ts#registerEventTriggers`), so write paths stay independent of the agent. */
export function onDataChanged(hook: AfterWriteHook): void {
  hooks.stoAfterWriteHook = hook;
}

/**
 * Every operational write: one transaction, bump the data version, mark open draft cards stale
 * (they were computed on older numbers), then fire the data-changed hook.
 */
export async function operationalWrite<T>(actorId: string | null, reason: string, fn: (tx: Tx) => Promise<T>, db?: Db): Promise<WriteResult<T>> {
  const database = db ?? (await getDb());
  const result = await database.transaction(async tx => {
    const value = await fn(tx);
    const dataVersion = await bumpDataVersion(tx);
    const stale = await tx.update(recommendations).set({ status: "stale" }).where(eq(recommendations.status, "draft")).returning({ id: recommendations.id });
    return { value, dataVersion, staleRecommendations: stale.map(r => r.id) };
  });
  try {
    await hooks.stoAfterWriteHook?.({ actorId, reason, staleRecommendations: result.staleRecommendations });
  } catch (error) {
    console.error("data.changed hook failed", error instanceof Error ? error.message : error); // never fail a committed write
  }
  return result;
}

const COLUMN_TABLES = {
  inbound_shipments: inboundShipments,
  options,
  orders,
  employees,
  suppliers,
} as const;

/** Apply engine effects (or their reverse) to database rows. */
export async function applyEffectRows(tx: Tx, effects: Effect[], direction: "forward" | "revert" = "forward"): Promise<void> {
  const list = direction === "forward" ? effects : [...effects].reverse();
  for (const e of list) {
    const value = direction === "forward" ? e.after : e.before;
    if (e.table === "settings") {
      await tx.update(settings).set({ [e.column]: value } as never).where(eq(settings.id, SETTINGS_ID));
    } else if (e.table === "inventory") {
      const [locationId, productId] = e.rowId.split(":");
      await tx.update(inventory).set({ [e.column]: value, updatedAt: new Date() } as never).where(and(eq(inventory.locationId, locationId!), eq(inventory.productId, productId!)));
    } else {
      const table = COLUMN_TABLES[e.table];
      await tx.update(table).set({ [e.column]: value } as never).where(eq(table.id, e.rowId));
    }
  }
}

export async function auditWrite(tx: Tx, actorId: string | null, action: string, entityType: string, entityId: string, before: unknown, after: unknown) {
  await audit(tx, { actorId, action, entityType, entityId, before, after });
}

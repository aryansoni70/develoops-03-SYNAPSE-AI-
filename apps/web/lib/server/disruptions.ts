import "server-only";
import { asc, desc, disruptionEffects as effectsTable, disruptions, eq, getDb, inArray, loadOpsData, sql, type Db } from "@sto/db";
import { addHours, disruptionEffects, timeLabel, type DisruptionType, type Effect, type OpsData } from "@sto/shared";
import { z } from "zod";
import { badRequest, conflict, notFound } from "@/lib/http";
import { applyEffectRows, auditWrite, operationalWrite } from "./writes";

export const recordDisruptionSchema = z.object({
  type: z.enum(["supplier_shutdown", "supplier_capacity", "shipment_delay", "quality_reject", "location_outage", "demand_spike", "order_change", "budget_cut", "option_change", "staff_unavailable"]),
  entityType: z.string().min(1).max(40),
  entityId: z.string().min(1).max(80),
  startsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  endsAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional(),
  days: z.number().int().min(1).max(60).optional(),
  magnitude: z.record(z.string(), z.union([z.number(), z.string()])).default({}),
  note: z.string().max(500).optional(),
  title: z.string().max(140).optional(),
  source: z.enum(["manual", "chat", "import"]).default("manual"),
});
export type RecordDisruptionInput = z.infer<typeof recordDisruptionSchema>;

/** A readable title from the data, e.g. "<supplier name> paused 5 Jan–12 Jan". */
export function disruptionTitle(data: OpsData, type: DisruptionType, entityId: string, startsAt: string, endsAt: string, magnitude: Record<string, number | string>): string {
  const window = `${timeLabel(startsAt).split(",")[0]}–${timeLabel(endsAt).split(",")[0]}`;
  const supplier = data.suppliers.find(s => s.id === entityId)?.name;
  const option = data.options.find(o => o.id === entityId);
  const optionName = option ? `${option.id} (${data.suppliers.find(s => s.id === option.supplierId)?.name ?? data.locations.find(l => l.id === option.sourceLocationId)?.name ?? option.kind})` : undefined;
  const location = data.locations.find(l => l.id === entityId.split(":")[0])?.name;
  const person = data.employees.find(e => e.id === entityId)?.name;
  switch (type) {
    case "supplier_shutdown": return `${supplier ?? entityId} paused ${window}`;
    case "supplier_capacity": return `${supplier ?? entityId} at ${magnitude.pct ?? "?"} % capacity ${window}`;
    case "shipment_delay": return `${optionName ?? entityId} late by ${magnitude.hours ?? "?"} h`;
    case "quality_reject": return `Quality reject: ${Math.abs(Number(magnitude.units ?? 0))} units at ${location ?? entityId}`;
    case "location_outage": return `${location ?? entityId} unavailable ${window}`;
    case "demand_spike": return `Demand spike at ${location ?? entityId}`;
    case "order_change": return `Order ${entityId} changed`;
    case "budget_cut": return `Budget cut to ₹${magnitude.budget ?? "?"}`;
    case "option_change": return `${optionName ?? entityId} changed`;
    case "staff_unavailable": return `${person ?? entityId} unavailable`;
  }
}

export async function recordDisruption(input: RecordDisruptionInput, actorId: string | null, db?: Db) {
  const database = db ?? (await getDb());
  const data = await loadOpsData(database);
  const endsAt = input.endsAt ?? addHours(input.startsAt, (input.days ?? data.settings.horizonDays) * 24);
  if (endsAt <= input.startsAt) throw badRequest("The window must end after it starts.");
  let effects: Effect[];
  try {
    effects = disruptionEffects(data, { type: input.type, entityType: input.entityType, entityId: input.entityId, startsAt: input.startsAt, endsAt, magnitude: input.magnitude });
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : "Invalid disruption.");
  }
  const title = input.title?.trim() || disruptionTitle(data, input.type, input.entityId, input.startsAt, endsAt, input.magnitude);
  const result = await operationalWrite(actorId, `disruption recorded: ${title}`, async tx => {
    const [row] = await tx.insert(disruptions).values({
      type: input.type, title, entityType: input.entityType, entityId: input.entityId, startsAt: input.startsAt, endsAt,
      magnitude: input.magnitude, source: input.source, recordedBy: actorId, note: input.note ?? null,
    }).returning();
    if (effects.length) await tx.insert(effectsTable).values(effects.map(e => ({ disruptionId: row!.id, tableName: e.table, rowId: e.rowId, column: e.column, before: e.before as never, after: e.after as never })));
    await applyEffectRows(tx, effects);
    await auditWrite(tx, actorId, "disruption.recorded", "disruption", row!.id, null, { title, effects: effects.length });
    return row!;
  }, database);
  return { disruption: result.value, effects, dataVersion: result.dataVersion };
}

/** Resolve: put every changed column back to its value before the disruption. */
export async function resolveDisruption(id: string, actorId: string | null, db?: Db) {
  const database = db ?? (await getDb());
  const [row] = await database.select().from(disruptions).where(eq(disruptions.id, id));
  if (!row) throw notFound("No such disruption.");
  if (row.status === "resolved") throw conflict("This disruption is already resolved.");
  const rows = await database.select().from(effectsTable).where(eq(effectsTable.disruptionId, id)).orderBy(asc(effectsTable.id));
  const effects: Effect[] = rows.map(r => ({ table: r.tableName as Effect["table"], rowId: r.rowId, column: r.column, before: r.before, after: r.after }));
  await operationalWrite(actorId, `disruption resolved: ${row.title}`, async tx => {
    await applyEffectRows(tx, effects, "revert");
    await tx.update(disruptions).set({ status: "resolved" }).where(eq(disruptions.id, id));
    await auditWrite(tx, actorId, "disruption.resolved", "disruption", id, { status: "active" }, { status: "resolved" });
  }, database);
}

export async function listDisruptions(status?: "active" | "resolved", db?: Db) {
  const database = db ?? (await getDb());
  const rows = await database.select().from(disruptions).where(status ? eq(disruptions.status, status) : sql`true`).orderBy(desc(disruptions.createdAt));
  const counts = rows.length
    ? await database.select({ id: effectsTable.disruptionId, n: sql<number>`count(*)::int` }).from(effectsTable).where(inArray(effectsTable.disruptionId, rows.map(r => r.id))).groupBy(effectsTable.disruptionId)
    : [];
  return rows.map(r => ({ ...r, createdAt: r.createdAt.toISOString(), effects: counts.find(c => c.id === r.id)?.n ?? 0 }));
}

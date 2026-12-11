/**
 * Task lifecycle (docs/08):
 *   sent → acknowledged → in_progress → done; any open state → blocked (reason);
 *   manager: reassign (→ sent, new assignee), cancel (→ cancelled).
 * Every transition writes audit_log and notifies the managers. Done on a transfer or buy marks its
 * shipment in transit and tells the receiving location's staff. Blocked fires the M7 hook.
 */
import "server-only";
import { and, asc, auditLog, desc, employees, eq, getDb, inArray, inboundShipments, inventory, loadOpsData, notifications, outbox, recommendations, tasks, type Db, type Tx } from "@sto/db";
import { ACTION_ROLES, timeLabel, type ActionType, type EmployeeRole } from "@sto/shared";
import { badRequest, conflict, forbidden, notFound } from "@/lib/http";
import { htmlEmail } from "./email";
import type { SessionEmployee } from "./session";
import { roleLabel } from "./task-message";
import { auditWrite, operationalWrite } from "./writes";

export type TaskRow = typeof tasks.$inferSelect;
export type TaskStatus = TaskRow["status"];
export type TaskTransition = "acknowledge" | "start" | "done" | "block" | "reassign" | "cancel";

const OPEN: TaskStatus[] = ["sent", "acknowledged", "in_progress", "blocked"];
const FROM: Record<Exclude<TaskTransition, "reassign" | "cancel">, TaskStatus[]> = {
  acknowledge: ["sent"],
  start: ["sent", "acknowledged"],
  done: ["sent", "acknowledged", "in_progress"],
  block: ["sent", "acknowledged", "in_progress"],
};
const TO: Record<TaskTransition, TaskStatus> = { acknowledge: "acknowledged", start: "in_progress", done: "done", block: "blocked", reassign: "sent", cancel: "cancelled" };
const STATUS_LABEL: Record<TaskStatus, string> = { sent: "Sent", acknowledged: "Acknowledged", in_progress: "In progress", done: "Done", blocked: "Can't do it", cancelled: "Cancelled" };

type BlockedHook = (info: { task: TaskRow; by: SessionEmployee; reason: string }) => void | Promise<void>;
const hooks = globalThis as unknown as { stoBlockedHook?: BlockedHook };
/** `task.blocked` agent trigger (registered by `events.ts#registerEventTriggers`). */
export function onTaskBlocked(hook: BlockedHook): void {
  hooks.stoBlockedHook = hook;
}

export interface TaskPatch {
  action: TaskTransition;
  reason?: string | null;
  assigneeId?: string | null;
}

async function getTask(db: Db | Tx, id: string): Promise<TaskRow> {
  const [row] = await db.select().from(tasks).where(eq(tasks.id, id));
  if (!row) throw notFound(`No task ${id}.`);
  return row;
}

async function managers(tx: Db | Tx) {
  return tx.select({ id: employees.id }).from(employees).where(eq(employees.role, "manager"));
}

async function notify(tx: Db | Tx, employeeIds: string[], n: { kind: string; title: string; body: string; taskId: string }) {
  const unique = [...new Set(employeeIds)];
  if (unique.length) await tx.insert(notifications).values(unique.map(employeeId => ({ employeeId, ...n, link: `/inbox?task=${n.taskId}` })));
}

/** Apply one transition. Returns the updated task and any outbox rows to send after the response. */
export async function updateTask(id: string, patch: TaskPatch, actor: SessionEmployee, db?: Db): Promise<{ task: TaskView; outboxIds: string[] }> {
  const database = db ?? (await getDb());
  const task = await getTask(database, id);
  const isManager = actor.role === "manager";
  if (!isManager && task.assigneeId !== actor.id) throw forbidden("Only the assignee or the manager can update this task.");
  if (!OPEN.includes(task.status)) throw conflict(`${task.id} is already ${STATUS_LABEL[task.status].toLowerCase()}.`);

  const to = TO[patch.action];
  const reason = patch.reason?.trim() || null;
  if (patch.action === "reassign" || patch.action === "cancel") {
    if (!isManager) throw forbidden(`Only the manager can ${patch.action} a task.`);
  } else if (!FROM[patch.action].includes(task.status)) {
    throw conflict(`${task.id} is ${STATUS_LABEL[task.status].toLowerCase()}; it cannot go to ${STATUS_LABEL[to].toLowerCase()}.`);
  }
  if (patch.action === "block" && !reason) throw badRequest("Say why you can't do it.");
  if (reason && reason.length > 500) throw badRequest("Keep the reason under 500 characters.");

  const outboxIds: string[] = [];
  const write = async (tx: Tx) => {
    const set: Partial<typeof tasks.$inferInsert> = { status: to, updatedAt: new Date() };
    if (patch.action === "block") set.blockedReason = reason;

    if (patch.action === "reassign") {
      const assignee = patch.assigneeId ? (await tx.select().from(employees).where(eq(employees.id, patch.assigneeId)))[0] : undefined;
      if (!assignee) throw badRequest("Pick who should do this instead.");
      if (!assignee.onShift) throw badRequest(`${assignee.name} is not on shift.`);
      const roles = ACTION_ROLES[task.kind as ActionType] as EmployeeRole[] | undefined;
      if (roles && !roles.includes(assignee.role)) throw badRequest(`${assignee.name} (${roleLabel(assignee.role)}) cannot do this task.`);
      set.assigneeId = assignee.id;
      set.blockedReason = null;
      const instructions = task.instructions.replace(/^Approved by .*$/m, line => `${line} · reassigned by ${actor.name}`);
      set.instructions = instructions;
      await notify(tx, [assignee.id], { kind: "task.assigned", title: `${task.id} · ${task.title}`, body: `Reassigned to you by ${actor.name}.`, taskId: task.id });
      if (assignee.email) {
        const subject = instructions.split("\n")[0]!;
        const [row] = await tx.insert(outbox).values({
          toEmail: assignee.email, toName: assignee.name, subject, bodyText: instructions,
          bodyHtml: htmlEmail(instructions, `${(process.env.APP_URL ?? "").replace(/\/$/, "")}/inbox?task=${task.id}`), status: "recorded", taskId: task.id,
        }).returning({ id: outbox.id });
        outboxIds.push(row!.id);
      }
    }

    if (patch.action === "done" && task.shipmentId) {
      const [s] = await tx.select().from(inboundShipments).where(eq(inboundShipments.id, task.shipmentId));
      if (s && s.status === "scheduled") {
        await tx.update(inboundShipments).set({ status: "in_transit" }).where(eq(inboundShipments.id, s.id));
        await auditWrite(tx, actor.id, "shipment.dispatched", "shipment", s.id, { status: s.status }, { status: "in_transit" });
        // Stock left the source: the reservation becomes a real deduction (projection unchanged).
        if (s.sourceLocationId && s.origin === "approved_task" && (task.kind === "transfer" || task.kind === "reallocate")) {
          const [inv] = await tx.select().from(inventory).where(and(eq(inventory.locationId, s.sourceLocationId), eq(inventory.productId, s.productId)));
          if (inv) {
            const units = Math.min(s.units, inv.reserved, inv.onHand);
            await tx.update(inventory).set({ onHand: inv.onHand - units, reserved: inv.reserved - units, updatedAt: new Date() }).where(and(eq(inventory.locationId, inv.locationId), eq(inventory.productId, inv.productId)));
            await auditWrite(tx, actor.id, "inventory.dispatched", "inventory", `${inv.locationId}:${inv.productId}`, { onHand: inv.onHand, reserved: inv.reserved }, { onHand: inv.onHand - units, reserved: inv.reserved - units });
          }
        }
        const staff = await tx.select({ id: employees.id }).from(employees).where(and(eq(employees.locationId, s.destinationLocationId), eq(employees.role, "shop_staff")));
        const data = await loadOpsData(tx);
        const product = data.products.find(p => p.id === s.productId)?.name ?? s.productId;
        await notify(tx, staff.map(x => x.id), { kind: "task.updated", title: `${s.units} ${product} on the way`, body: `${s.units} ${product} on the way, ETA ${timeLabel(s.eta)} (${task.id}).`, taskId: task.id });
      }
    }

    if (patch.action === "cancel" && task.shipmentId) {
      const [s] = await tx.select().from(inboundShipments).where(eq(inboundShipments.id, task.shipmentId));
      if (s && s.status === "scheduled" && s.origin === "approved_task" && task.kind !== "reroute") {
        await tx.update(inboundShipments).set({ status: "cancelled" }).where(eq(inboundShipments.id, s.id));
        await auditWrite(tx, actor.id, "shipment.cancelled", "shipment", s.id, { status: s.status }, { status: "cancelled" });
        if (s.sourceLocationId) {
          const [inv] = await tx.select().from(inventory).where(and(eq(inventory.locationId, s.sourceLocationId), eq(inventory.productId, s.productId)));
          if (inv) await tx.update(inventory).set({ reserved: Math.max(0, inv.reserved - s.units), updatedAt: new Date() }).where(and(eq(inventory.locationId, inv.locationId), eq(inventory.productId, inv.productId)));
        }
      }
    }

    await tx.update(tasks).set(set).where(eq(tasks.id, task.id));
    await auditWrite(tx, actor.id, `task.${patch.action}`, "task", task.id, { status: task.status, assigneeId: task.assigneeId }, { status: to, assigneeId: set.assigneeId ?? task.assigneeId, reason });
    const managerIds = (await managers(tx)).map(m => m.id).filter(m => m !== actor.id);
    await notify(tx, managerIds, {
      kind: "task.updated",
      title: `${task.id} · ${STATUS_LABEL[to]}`,
      body: `${actor.name}: ${task.title}${reason ? ` — "${reason}"` : ""}`,
      taskId: task.id,
    });
  };

  // Cancelling a transfer gives stock back to the plan: that is an operational change.
  if (patch.action === "cancel" && task.shipmentId) await operationalWrite(actor.id, "task.cancelled", write, database);
  else await database.transaction(write);

  const updated = await getTask(database, task.id);
  if (patch.action === "block") {
    try {
      await hooks.stoBlockedHook?.({ task: updated, by: actor, reason: reason! });
    } catch (error) {
      console.error("task.blocked hook failed", error instanceof Error ? error.message : error);
    }
  }
  return { task: (await taskViews(database, [updated]))[0]!, outboxIds };
}

export async function taskViews(db: Db, rows: TaskRow[]) {
  const people = new Map((await db.select({ id: employees.id, name: employees.name, role: employees.role }).from(employees)).map(e => [e.id, e]));
  const recIds = [...new Set(rows.map(r => r.recommendationId).filter((x): x is string => Boolean(x)))];
  const recs = recIds.length ? await db.select({ id: recommendations.id, title: recommendations.title, disruptionId: recommendations.disruptionId, conversationId: recommendations.conversationId }).from(recommendations).where(inArray(recommendations.id, recIds)) : [];
  const recById = new Map(recs.map(r => [r.id, r]));
  return rows.map(t => ({
    id: t.id, title: t.title, kind: t.kind, status: t.status, statusLabel: STATUS_LABEL[t.status], instructions: t.instructions, dueAt: t.dueAt,
    blockedReason: t.blockedReason, orderIds: t.orderIds, shipmentId: t.shipmentId,
    assigneeId: t.assigneeId, assigneeName: people.get(t.assigneeId)?.name ?? t.assigneeId, assigneeRole: people.get(t.assigneeId)?.role ?? null,
    recommendation: t.recommendationId ? recById.get(t.recommendationId) ?? null : null,
    createdAt: t.createdAt.toISOString(), updatedAt: t.updatedAt.toISOString(),
  }));
}
export type TaskView = Awaited<ReturnType<typeof taskViews>>[number];

/** The Tasks board: everyone's tasks for the manager, own tasks for everyone else. */
export async function listTasks(viewer: SessionEmployee, filters: { recommendationId?: string | null } = {}, db?: Db) {
  const database = db ?? (await getDb());
  const conds = [
    viewer.role === "manager" || viewer.role === "purchasing" ? undefined : eq(tasks.assigneeId, viewer.id),
    filters.recommendationId ? eq(tasks.recommendationId, filters.recommendationId) : undefined,
  ].filter(Boolean);
  const rows = await database.select().from(tasks).where(conds.length ? and(...conds) : undefined).orderBy(asc(tasks.id));
  return taskViews(database, rows);
}

export async function getTaskView(id: string, viewer: SessionEmployee, db?: Db) {
  const database = db ?? (await getDb());
  const row = await getTask(database, id);
  if (viewer.role !== "manager" && viewer.role !== "purchasing" && row.assigneeId !== viewer.id) throw forbidden("This task is not yours.");
  const history = await database.select().from(auditLog).where(and(eq(auditLog.entityType, "task"), eq(auditLog.entityId, id))).orderBy(desc(auditLog.at));
  const people = new Map((await database.select({ id: employees.id, name: employees.name }).from(employees)).map(e => [e.id, e.name]));
  return {
    ...(await taskViews(database, [row]))[0]!,
    history: history.map(h => ({ action: h.action, by: h.actorId ? people.get(h.actorId) ?? h.actorId : null, at: h.at.toISOString(), after: h.after })),
  };
}

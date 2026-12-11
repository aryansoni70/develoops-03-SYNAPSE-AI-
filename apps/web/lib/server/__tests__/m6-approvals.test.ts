import { beforeEach, describe, expect, it } from "vitest";
import { and, eq, inboundShipments, inventory, loadOpsData, memoryDb, messages, notifications, outbox, recommendations, useDbForTests, writeSeed, type Db } from "@sto/db";
import type { ChatEventName, MessagePart, PlanActionInput } from "@sto/shared";
import { createConversation } from "../agent/repository";
import { createPlannerTools } from "../agent/tool-registry";
import { runTool, type ToolContext } from "../agent/tools";
import { recordDisruption } from "../disruptions";
import { sendOutbox } from "../email";
import { listNotifications, markRead, unreadSummary } from "../notifications";
import { approveRecommendation, asInputs, editRecommendation, getRecommendation, rejectRecommendation } from "../recommendations";
import { loadEmployee, type SessionEmployee } from "../session";
import { patchSettings } from "../settings";
import { getShopView } from "../shop";
import { listTasks, onTaskBlocked, updateTask } from "../tasks";
import { operationalWrite } from "../writes";

let db: Db;
let conversationId: string;
let disruptionId: string;
const people: Record<string, SessionEmployee> = {};

async function person(role: SessionEmployee["role"], opts: { onShift?: boolean } = {}) {
  const data = await loadOpsData(db);
  const e = data.employees.find(x => x.role === role && (opts.onShift === undefined || x.onShift === opts.onShift))!;
  return (await loadEmployee(e.id))!;
}

beforeEach(async () => {
  db = await memoryDb();
  await writeSeed(db);
  useDbForTests(db);
  people.manager = await person("manager");
  people.purchasing = await person("purchasing");
  people.supervisor = await person("warehouse_supervisor", { onShift: true });
  conversationId = (await createConversation(db, people.manager.id)).id;
  const data = await loadOpsData(db);
  const supplier = data.suppliers.find(s => data.shipments.some(sh => sh.supplierId === s.id && sh.status === "scheduled"))!;
  disruptionId = (await recordDisruption({ type: "supplier_shutdown", entityType: "supplier", entityId: supplier.id, startsAt: `${data.settings.horizonStart}T00:00`, days: 7, magnitude: {}, source: "manual" }, people.manager.id, db)).disruption.id;
});

function context() {
  const events: { event: ChatEventName; data: unknown }[] = [];
  const parts: MessagePart[] = [];
  const t: ToolContext = {
    db, employee: people.manager!, conversationId, messageId: null as unknown as string, disruptionId,
    emit: (event, data) => events.push({ event, data }), addPart: p => parts.push(p), signal: new AbortController().signal, dataVersion: 0,
    data: () => loadOpsData(db),
  };
  return { t, events, parts };
}
const tools = createPlannerTools();
async function call(name: string, input: unknown, ctx = context()) {
  const result = await runTool(tools, name, input, ctx.t);
  return { ...result, json: JSON.parse(result.content) as Record<string, any>, ...ctx };
}

/** The cheapest feasible plan from compare_plans, proposed as a card. */
async function proposeBest(): Promise<{ id: string; actions: PlanActionInput[] }> {
  const cmp = await call("compare_plans", {});
  const plan = (cmp.json.plans as any[]).find(p => p.actions.length && p.saved.length)!;
  const proposed = await call("propose_plan", { strategy: plan.strategy, title: `Plan · ${plan.label}`, actions: plan.actions, rationale: "Saves the strategic customer first." });
  expect(proposed.isError).toBe(false);
  expect(proposed.events.map(e => e.event)).toContain("recommendation");
  expect(proposed.parts.some(p => p.type === "recommendation")).toBe(true);
  return { id: proposed.json.recommendationId, actions: plan.actions };
}

describe("M6 plan cards, approval and tasks", () => {
  it("propose_plan stores a validated draft card; invalid actions come back as fixable errors", async () => {
    const { id } = await proposeBest();
    const card = await getRecommendation(id, db);
    expect(card.status).toBe("draft");
    expect(card.revision).toBe(1);
    expect(card.disruptionId).toBe(disruptionId);
    expect(card.actions.length).toBeGreaterThan(0);
    expect(card.actions.every(a => a.assigneeName)).toBe(true);
    expect(card.impact.saved.length).toBeGreaterThan(0);
    for (const call of card.customerCalls) expect(call.message.length).toBeGreaterThan(20);

    const bad = await call("propose_plan", { strategy: "lowest-cost", title: "Bad", rationale: "", actions: [{ type: "buy", optionId: "NOPE", units: 5, toLocationId: card.actions[0]!.toLocationId, forOrderIds: [] }] });
    expect(bad.isError).toBe(true);
    expect(bad.content).toMatch(/A1\.optionId: No option NOPE/);
  });

  it("edit validates live, saving stores a revision and tells the agent", async () => {
    const { id } = await proposeBest();
    const card = await getRecommendation(id, db);
    const inputs = asInputs(card.actions);
    const tooMany = inputs.map((a, i) => (i === 0 ? { ...a, units: 99_999 } : a));
    const live = await editRecommendation(id, { actions: tooMany }, people.manager!, db);
    expect(live.validation.errors.length).toBeGreaterThan(0);
    expect(live.recommendation).toBeNull();
    await expect(editRecommendation(id, { actions: tooMany, save: true }, people.manager!, db)).rejects.toThrow(/Fix the highlighted/);
    await expect(editRecommendation(id, { actions: inputs }, people.purchasing!, db)).rejects.toThrow(/Only the manager/);

    const saved = await editRecommendation(id, { actions: inputs, save: true }, people.manager!, db);
    expect(saved.recommendation!.revision).toBe(2);
    expect(saved.recommendation!.editedBy).toBe(people.manager!.name);
    const msgs = await db.select().from(messages).where(eq(messages.conversationId, conversationId));
    expect(msgs.some(m => m.role === "system" && m.content.includes("revision 2"))).toBe(true);
  });

  it("approve: manager only, current revision, then tasks, shipments, reservations, inbox, outbox, audit and event", async () => {
    const { id } = await proposeBest();
    const other = await proposeBest();
    await expect(approveRecommendation(id, { revision: 1 }, people.purchasing!, { db })).rejects.toThrow(/Only the manager/);
    await expect(approveRecommendation(id, { revision: 2 }, people.manager!, { db })).rejects.toThrow(/revision 1/);

    const before = await loadOpsData(db);
    const result = await approveRecommendation(id, { revision: 1, note: "Go." }, people.manager!, { db, appUrl: "http://app.test" });
    const card = result.recommendation;
    expect(card.status).toBe("approved");
    expect(card.decidedBy).toBe(people.manager!.name);
    expect(result.taskIds[0]).toBe("T-001");
    expect(card.actions.every(a => a.task?.status === "sent")).toBe(true);

    const after = await loadOpsData(db);
    expect(after.settings.dataVersion).toBe(before.settings.dataVersion + 1);
    const moved = card.actions.filter(a => a.type === "transfer" || a.type === "buy");
    const created = await db.select().from(inboundShipments).where(eq(inboundShipments.recommendationId, id));
    expect(created.filter(s => s.origin === "approved_task").length).toBeGreaterThanOrEqual(moved.length);
    for (const a of card.actions.filter(x => x.type === "transfer")) {
      const was = before.inventory.find(r => r.locationId === a.fromLocationId && r.productId === a.productId)!;
      const now = after.inventory.find(r => r.locationId === a.fromLocationId && r.productId === a.productId)!;
      expect(now.reserved).toBe(was.reserved + a.units);
    }
    // The approved plan now protects the orders it saved.
    const risk = await call("get_risk_overview", {});
    for (const s of card.impact.saved) expect(JSON.stringify(risk.json)).not.toContain(`"orderId":"${s.orderId}","customer`);

    for (const a of card.actions) {
      const inbox = await listNotifications(a.assigneeId!, db);
      expect(inbox.some(n => n.kind === "task.assigned" && n.task?.id === a.task!.id)).toBe(true);
    }
    const mails = await db.select().from(outbox);
    expect(mails.length).toBe(result.outboxIds.length);
    expect(mails.every(m => m.status === "recorded" && m.subject.startsWith("Task T-") && m.bodyHtml?.includes("http://app.test/inbox?task="))).toBe(true);
    expect(mails[0]!.bodyText).toContain("Note from manager: Go.");
    await sendOutbox(result.outboxIds, db); // no RESEND_API_KEY in tests: stays recorded
    expect((await db.select().from(outbox)).every(m => m.status === "recorded")).toBe(true);

    const msgs = await db.select().from(messages).where(eq(messages.conversationId, conversationId));
    expect(msgs.some(m => (m.parts as MessagePart[]).some(p => p.type === "event" && p.kind === "recommendation.approved" && p.text.includes(people.manager!.name)))).toBe(true);
    const [superseded] = await db.select().from(recommendations).where(eq(recommendations.id, other.id));
    expect(superseded!.status).toBe("superseded");
    await expect(approveRecommendation(id, { revision: 1 }, people.manager!, { db })).rejects.toThrow(/approved/);
  });

  it("a data change makes a draft stale and approval is refused", async () => {
    const { id } = await proposeBest();
    await operationalWrite(people.manager!.id, "test", async () => undefined, db);
    expect((await getRecommendation(id, db)).status).toBe("stale");
    await expect(approveRecommendation(id, { revision: 1 }, people.manager!, { db })).rejects.toThrow(/Refresh/);
  });

  it("task lifecycle: assignee steps, done dispatches the shipment, managers and receiving staff are told; block needs a reason", async () => {
    const { id } = await proposeBest();
    const { recommendation } = await approveRecommendation(id, { revision: 1 }, people.manager!, { db });
    const transfer = recommendation.actions.find(a => a.type === "transfer") ?? recommendation.actions.find(a => a.task?.id)!;
    const assignee = (await loadEmployee(transfer.assigneeId!))!;
    const taskId = transfer.task!.id;
    const stranger = assignee.id === people.purchasing!.id ? people.supervisor! : people.purchasing!;
    await expect(updateTask(taskId, { action: "acknowledge" }, stranger, db)).rejects.toThrow(/assignee or the manager/);

    expect((await updateTask(taskId, { action: "acknowledge" }, assignee, db)).task.status).toBe("acknowledged");
    await expect(updateTask(taskId, { action: "acknowledge" }, assignee, db)).rejects.toThrow(/cannot go to/);
    expect((await updateTask(taskId, { action: "start" }, assignee, db)).task.status).toBe("in_progress");
    const managerInbox = await listNotifications(people.manager!.id, db);
    expect(managerInbox.some(n => n.kind === "task.updated" && n.title.includes(taskId))).toBe(true);

    const before = await loadOpsData(db);
    const done = await updateTask(taskId, { action: "done" }, assignee, db);
    expect(done.task.status).toBe("done");
    if (done.task.shipmentId) {
      const [s] = await db.select().from(inboundShipments).where(eq(inboundShipments.id, done.task.shipmentId));
      expect(s!.status).toBe("in_transit");
      if (transfer.type === "transfer") {
        const [inv] = await db.select().from(inventory).where(and(eq(inventory.locationId, transfer.fromLocationId!), eq(inventory.productId, transfer.productId)));
        const was = before.inventory.find(r => r.locationId === transfer.fromLocationId && r.productId === transfer.productId)!;
        expect(inv!.onHand - inv!.reserved).toBe(was.onHand - was.reserved);
        const staff = before.employees.filter(e => e.role === "shop_staff" && e.locationId === transfer.toLocationId);
        for (const e of staff) expect((await listNotifications(e.id, db)).some(n => n.title.includes("on the way"))).toBe(true);
      }
      // Dispatching changes no promise: the version stays.
      expect((await loadOpsData(db)).settings.dataVersion).toBe(before.settings.dataVersion);
    }
    await expect(updateTask(taskId, { action: "start" }, assignee, db)).rejects.toThrow(/already done/);

    const other = recommendation.actions.find(a => a.task && a.task.id !== taskId);
    if (other) {
      const who = (await loadEmployee(other.assigneeId!))!;
      await expect(updateTask(other.task!.id, { action: "block" }, who, db)).rejects.toThrow(/Say why/);
      const blocked: string[] = [];
      onTaskBlocked(({ task, reason }) => { blocked.push(`${task.id}:${reason}`); });
      expect((await updateTask(other.task!.id, { action: "block", reason: "Van is in the workshop" }, who, db)).task.blockedReason).toBe("Van is in the workshop");
      expect(blocked).toEqual([`${other.task!.id}:Van is in the workshop`]);
      onTaskBlocked(() => undefined);
      await expect(updateTask(other.task!.id, { action: "reassign", assigneeId: who.id }, who, db)).rejects.toThrow(/Only the manager/);
      expect((await updateTask(other.task!.id, { action: "cancel" }, people.manager!, db)).task.status).toBe("cancelled");
    }
    expect((await listTasks(assignee, {}, db)).every(t => t.assigneeId === assignee.id)).toBe(true);
    expect((await listTasks(people.manager!, {}, db)).length).toBe(recommendation.actions.length);
  });

  it("reject needs a reason, records it and hands the agent a follow-up message", async () => {
    const { id } = await proposeBest();
    await expect(rejectRecommendation(id, { reason: "  " }, people.manager!, db)).rejects.toThrow(/Say why/);
    const result = await rejectRecommendation(id, { reason: "Do not use that supplier" }, people.manager!, db);
    expect(result.recommendation.status).toBe("rejected");
    expect(result.recommendation.rejectReason).toBe("Do not use that supplier");
    expect(result.followUp).toContain("Do not use that supplier");
    expect(result.conversationId).toBe(conversationId);
  });

  it("notifications: unread count, latest, mark read only your own", async () => {
    const { id } = await proposeBest();
    const { recommendation } = await approveRecommendation(id, { revision: 1 }, people.manager!, { db });
    const assigneeId = recommendation.actions[0]!.assigneeId!;
    const summary = await unreadSummary(assigneeId, db);
    expect(summary.count).toBeGreaterThan(0);
    expect(summary.latest?.task?.id).toMatch(/^T-\d{3}$/);
    const otherId = assigneeId === people.manager!.id ? people.purchasing!.id : people.manager!.id;
    await expect(markRead(otherId, summary.latest!.id, db)).rejects.toThrow(/No such/);
    await markRead(assigneeId, summary.latest!.id, db);
    expect((await unreadSummary(assigneeId, db)).count).toBe(summary.count - 1);
    const [row] = await db.select().from(notifications).where(eq(notifications.id, summary.latest!.id));
    expect(row!.readAt).not.toBeNull();
  });
  it("a tight budget drops an order; the approved plan puts that customer on the shop's call list with a drafted message", async () => {
    await patchSettings({ disruptionBudget: 500 }, people.manager!.id);
    const cmp = await call("compare_plans", {});
    const plan = (cmp.json.plans as any[]).find(p => p.actions.length && p.lost?.length);
    expect(plan, "a plan that loses an order at the tighter budget").toBeTruthy();
    const proposed = await call("propose_plan", { strategy: plan.strategy, title: `Plan · ${plan.label}`, actions: plan.actions, rationale: "Fits the budget." });
    expect(proposed.isError).toBe(false);
    const { recommendation } = await approveRecommendation(proposed.json.recommendationId, { revision: 1 }, people.manager!, { db });
    expect(recommendation.impact.lost.length).toBeGreaterThan(0);
    const data = await loadOpsData(db);
    for (const lost of recommendation.impact.lost) {
      const order = data.orders.find(o => o.id === lost.orderId)!;
      const shop = await getShopView(order.locationId, people.manager!);
      const row = shop.calls.find(c => c.orderId === lost.orderId);
      expect(row, `${lost.orderId} on the call list`).toBeTruthy();
      expect(row!.message.length).toBeGreaterThan(20);
    }
  });
});

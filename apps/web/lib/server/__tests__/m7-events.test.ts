import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeProvider, type CompletionRequest } from "@sto/agent";
import { disruptions, eq, loadOpsData, memoryDb, messages, recommendations, useDbForTests, writeSeed, type Db } from "@sto/db";
import type { MessagePart } from "@sto/shared";
import { createConversation, listMessages } from "../agent/repository";
import { recordDisruption } from "../disruptions";
import { afterDataChanged, afterDisruptionRecorded, afterTaskBlocked, DATA_CHANGED_DEBOUNCE_MS, registerEventTriggers, runEventTurn, setEventScheduler, startReplay } from "../events";
import { approveRecommendation } from "../recommendations";
import { loadEmployee, type SessionEmployee } from "../session";
import { patchSettings } from "../settings";
import { updateTask } from "../tasks";
import { createPlannerTools } from "../agent/tool-registry";
import { runTool, type ToolContext } from "../agent/tools";

let db: Db;
let fake: FakeProvider;
let manager: SessionEmployee;
let jobs: (() => Promise<void>)[];
let conversationId: string;

beforeEach(async () => {
  db = await memoryDb();
  await writeSeed(db);
  useDbForTests(db);
  fake = new FakeProvider();
  jobs = [];
  setEventScheduler(job => { jobs.push(job); });
  const data = await loadOpsData(db);
  manager = (await loadEmployee(data.employees.find(e => e.role === "manager")!.id))!;
  conversationId = (await createConversation(db, manager.id)).id;
});
afterEach(() => setEventScheduler(null));

const pause = async () => {
  const data = await loadOpsData(db);
  const supplier = data.suppliers.find(s => data.shipments.some(sh => sh.supplierId === s.id && sh.status === "scheduled"))!;
  return (await recordDisruption({ type: "supplier_shutdown", entityType: "supplier", entityId: supplier.id, startsAt: `${data.settings.horizonStart}T00:00`, days: 7, magnitude: {}, source: "manual" }, manager.id, db)).disruption;
};

function lastToolResult(req: CompletionRequest): Record<string, any> {
  for (const m of [...req.messages].reverse()) {
    if (typeof m.content === "string") continue;
    const block = [...m.content].reverse().find(b => b.type === "tool_result");
    if (block && block.type === "tool_result") return JSON.parse(block.content);
  }
  throw new Error("no tool result");
}

/** The model compares plans and proposes the first one that saves something. */
function enqueueProposal(text = "Here is the plan to approve.") {
  fake.enqueue(
    "planner",
    FakeProvider.toolCall("compare_plans", {}),
    req => {
      const plan = (lastToolResult(req).plans as any[]).find(p => p.actions.length && p.saved.length)!;
      return FakeProvider.toolCall("propose_plan", { strategy: plan.strategy, title: plan.label, actions: plan.actions, rationale: "Keeps the first breach." }, text);
    },
  );
}

/** A draft card proposed in `conversationId` through the real tool. */
async function draftCard(disruptionId: string): Promise<string> {
  const tools = createPlannerTools();
  const ctx: ToolContext = {
    db, employee: manager, conversationId, messageId: null as unknown as string, disruptionId,
    emit: () => undefined, addPart: () => undefined, signal: new AbortController().signal, dataVersion: 0, data: () => loadOpsData(db),
  };
  const cmp = JSON.parse((await runTool(tools, "compare_plans", {}, ctx)).content);
  const plan = cmp.plans.find((p: any) => p.actions.length && p.saved.length);
  const proposed = await runTool(tools, "propose_plan", { strategy: plan.strategy, title: plan.label, actions: plan.actions, rationale: "x" }, ctx);
  expect(proposed.isError).toBe(false);
  return JSON.parse(proposed.content).recommendationId;
}

describe("M7 event-triggered runs", () => {
  it("disruption.recorded: opens the disruption's chat at once, then analyses without anyone typing", async () => {
    const d = await pause();
    const id = await afterDisruptionRecorded(d.id, manager.id, { db, provider: fake });
    expect(id).toBeTruthy();
    const [row] = await db.select().from(disruptions).where(eq(disruptions.id, d.id));
    expect(row!.conversationId).toBe(id);
    expect(jobs).toHaveLength(1);

    enqueueProposal();
    await jobs[0]!();
    const saved = await listMessages(db, id!);
    expect(saved.map(m => m.role)).toEqual(["system", "assistant"]);
    expect(saved[0]!.content).toMatch(/^\[event\] .+was recorded\. Analyse the impact and propose plans\./);
    expect((saved[1]!.parts as MessagePart[]).some(p => p.type === "recommendation")).toBe(true);
    const cards = await db.select().from(recommendations).where(eq(recommendations.conversationId, id!));
    expect(cards).toHaveLength(1);
    expect(cards[0]!.status).toBe("draft");
    // Recording again reuses the same chat.
    expect(await afterDisruptionRecorded(d.id, manager.id, { db, provider: fake })).toBe(id);
  });

  it("data.changed: only when drafts went stale, once per conversation per 20 s, and it can replace the stale card", async () => {
    registerEventTriggers();
    const d = await pause();
    // Nothing is open: a budget edit starts no run.
    await patchSettings({ disruptionBudget: 900 }, manager.id);
    expect(jobs).toHaveLength(0);

    const cardId = await draftCard(d.id);
    await patchSettings({ disruptionBudget: 500 }, manager.id);
    const [stale] = await db.select().from(recommendations).where(eq(recommendations.id, cardId));
    expect(stale!.status).toBe("stale");
    expect(jobs).toHaveLength(1);

    // A burst of edits inside the window does not start another run.
    expect(await afterDataChanged({ reason: "settings.updated", staleRecommendations: [cardId] }, { db, now: Date.now() + 1000 })).toEqual([]);
    expect(await afterDataChanged({ reason: "settings.updated", staleRecommendations: [cardId] }, { db, now: Date.now() + DATA_CHANGED_DEBOUNCE_MS + 5000 })).toEqual([stale!.conversationId]);

    // The run tells the model which card is stale and the model proposes a replacement.
    fake.enqueue("planner", req => {
      const last = req.messages.at(-1)!;
      const text = typeof last.content === "string" ? last.content : JSON.stringify(last.content);
      expect(text).toContain(cardId);
      expect(text).toContain("Previous cards are stale");
      return FakeProvider.toolCall("compare_plans", {});
    }, req => {
      const plan = (lastToolResult(req).plans as any[]).find(p => p.actions.length)!;
      return FakeProvider.toolCall("propose_plan", { strategy: plan.strategy, title: plan.label, actions: plan.actions, rationale: "Fits the new budget.", previousRecommendationId: cardId }, "Updated for the new budget.");
    });
    const result = await runEventTurn(stale!.conversationId!, "data.changed", `Data changed (settings.updated). Previous cards are stale: "x" (${cardId}). Re-check.`, { db, provider: fake });
    expect(result).toEqual({ started: true });
    const all = await db.select().from(recommendations).where(eq(recommendations.conversationId, stale!.conversationId!));
    expect(all.some(r => r.status === "draft")).toBe(true);
  });

  it("approving a plan (which stales its sibling drafts) does not start a data.changed run", async () => {
    registerEventTriggers();
    const d = await pause();
    const a = await draftCard(d.id);
    await draftCard(d.id);
    await approveRecommendation(a, { revision: 1 }, manager, { db });
    expect(jobs).toHaveLength(0);
  });

  it("task.blocked: the plan's chat is asked for an alternative with the person and reason", async () => {
    registerEventTriggers();
    const d = await pause();
    const id = await draftCard(d.id);
    const { recommendation } = await approveRecommendation(id, { revision: 1 }, manager, { db });
    const action = recommendation.actions.find(a => a.task)!;
    const assignee = (await loadEmployee(action.assigneeId!))!;
    jobs.length = 0;
    await updateTask(action.task!.id, { action: "block", reason: "Van is in the workshop" }, assignee, db);
    expect(jobs).toHaveLength(1);

    enqueueProposal("Alternative plan.");
    await jobs[0]!();
    const saved = await listMessages(db, recommendation.conversationId!);
    const event = saved.find(m => m.role === "system" && m.content.includes("blocked by"))!;
    expect(event.content).toBe(`[event] Task ${action.task!.id} blocked by ${assignee.name}: "Van is in the workshop". Propose an alternative.`);
    expect(saved.at(-1)!.role).toBe("assistant");
    expect(await afterTaskBlocked({ task: { id: "T-999", recommendationId: null }, by: assignee, reason: "x" }, { db })).toBeNull();
  });

  it("replay: runs in the open chat or the disruption's chat; refuses while a reply is being written", async () => {
    const d = await pause();
    const own = await startReplay({ employee: manager, conversationId }, { db, provider: fake });
    expect(own).toBe(conversationId);
    const viaDisruption = await startReplay({ employee: manager, disruptionId: d.id }, { db, provider: fake });
    const fresh = await startReplay({ employee: manager }, { db, provider: fake });
    expect(new Set([own, viaDisruption, fresh]).size).toBe(3);
    expect(jobs).toHaveLength(3);

    fake.enqueue("planner", FakeProvider.text("Nothing changed."));
    await jobs[0]!();
    const saved = await listMessages(db, own);
    expect(saved[0]!.content).toBe("[event] Re-run the analysis on current data.");
    expect(saved[0]!.parts).toEqual([{ type: "event", kind: "replay", text: "Re-run the analysis on current data." }]);

    await db.insert(messages).values({ conversationId: viaDisruption, role: "assistant", status: "streaming", parts: [], heartbeatAt: new Date() });
    await expect(startReplay({ employee: manager, conversationId: viaDisruption }, { db })).rejects.toThrow(/already running/);
    expect(await runEventTurn(viaDisruption, "replay", "x", { db })).toEqual({ started: false, reason: "busy" });
  });
});

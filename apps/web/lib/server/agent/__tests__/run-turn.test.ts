import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeProvider, type CompletionRequest } from "@sto/agent";
import { agentRunEvents, agentRuns, eq, memoryDb, messages, useDbForTests, writeSeed, type Db } from "@sto/db";
import type { ChatEventName, MessagePart } from "@sto/shared";
import { recordDisruption } from "../../disruptions";
import { createConversation, listMessages } from "../repository";
import { describeActions, historyToMessages, runPlannerTurn } from "../run-turn";
import { parseSse } from "../../sse";

let db: Db;
let fake: FakeProvider;
const employee = { id: "E-AARAV", name: "Manager", role: "manager" as const, locationId: null, locationName: null, email: null, onShift: true };

beforeEach(async () => {
  db = await memoryDb();
  await writeSeed(db);
  useDbForTests(db);
  fake = new FakeProvider();
});
afterEach(() => {
  delete process.env.AI_MODEL_AGENT_FALLBACK;
});

const seedPause = () => recordDisruption({ type: "supplier_shutdown", entityType: "supplier", entityId: "S-CCS", startsAt: "2027-03-25T00:00", days: 7, magnitude: {}, source: "manual" }, "E-AARAV", db);

/** The JSON of the newest tool result the model was shown. */
function lastToolResult(req: CompletionRequest): Record<string, any> {
  for (const m of [...req.messages].reverse()) {
    if (typeof m.content === "string") continue;
    const block = [...m.content].reverse().find(b => b.type === "tool_result");
    if (block && block.type === "tool_result") return JSON.parse(block.content);
  }
  throw new Error("no tool result");
}

async function turn(content: string, opts: { signal?: AbortSignal } = {}) {
  const conversation = await createConversation(db, "E-AARAV");
  const events: { event: ChatEventName; data: any }[] = [];
  const result = await runPlannerTurn({
    conversation,
    employee,
    content,
    emit: (event, data) => events.push({ event, data }),
    signal: opts.signal ?? new AbortController().signal,
    db,
    provider: fake,
  });
  return { result, events, conversation };
}

describe("runPlannerTurn", () => {
  it("streams steps and text, saves the reply with its parts, and records the run with a trace", async () => {
    await seedPause();
    fake.enqueue(
      "planner",
      FakeProvider.withReasoning("Check the projection first.", FakeProvider.toolCall("get_risk_overview", {})),
      req => {
        const risk = lastToolResult(req);
        const fb = risk.kpis.firstBreach;
        return FakeProvider.text(`${fb.orderId} for ${fb.customer} breaks first, ${fb.dueLabel}, short ${fb.short}.`);
      },
    );
    const { result, events, conversation } = await turn("What breaks first?");
    expect(result.status).toBe("complete");
    const names = events.map(e => e.event);
    expect(names[0]).toBe("message.start");
    expect(names).toContain("reasoning.delta");
    expect(names).toContain("step");
    expect(names.at(-1)).toBe("message.end");
    const text = events.filter(e => e.event === "text.delta").map(e => e.data.text).join("");
    expect(text).toMatch(/^PU-216 for .+ breaks first/);

    const saved = await listMessages(db, conversation.id);
    expect(saved.map(m => m.role)).toEqual(["user", "assistant"]);
    const reply = saved[1]!;
    expect(reply.status).toBe("complete");
    expect(reply.content).toBe(text);
    const parts = reply.parts as MessagePart[];
    expect(parts.find(p => p.type === "reasoning")).toMatchObject({ text: "Check the projection first." });
    expect(parts.find(p => p.type === "step")).toMatchObject({ label: "Checking what breaks first", status: "done" });

    // The model saw the ops context in the latest user message, and no seed data in the system prompt.
    const firstCall = fake.calls[0]!;
    const lastUser = firstCall.messages.at(-1)!;
    expect(typeof lastUser.content === "string" ? lastUser.content : JSON.stringify(lastUser.content)).toMatch(/<ops_context>[\s\S]*First breach: PU-216/);
    expect(firstCall.system).not.toMatch(/PU-216/);

    const [run] = await db.select().from(agentRuns).where(eq(agentRuns.messageId, reply.id));
    expect(run).toMatchObject({ agent: "planner", trigger: "chat", status: "ok", promptVersion: "planner.v1" });
    const trace = await db.select().from(agentRunEvents).where(eq(agentRunEvents.runId, run!.id));
    const kinds = trace.sort((a, b) => a.seq - b.seq).map(e => e.kind);
    expect(kinds[0]).toBe("turn.accepted");
    expect(kinds).toEqual(expect.arrayContaining(["context.snapshot", "tool.proposed", "tool.started", "tool.finished", "model_call.finished", "stream.first_text"]));
    expect(kinds.at(-1)).toBe("turn.completed");
    // Tool results are never traced.
    expect(JSON.stringify(trace)).not.toMatch(/atRiskOrders/);
  });

  it("draws the stock timeline chart from get_stock_timeline → display_chart", async () => {
    await seedPause();
    fake.enqueue(
      "planner",
      FakeProvider.toolCall("get_risk_overview", {}),
      req => {
        const fb = lastToolResult(req).atRiskOrders[0];
        return FakeProvider.toolCall("get_stock_timeline", { locationId: fb.locationId, productId: fb.productId });
      },
      req => FakeProvider.toolCall("display_chart", { kind: "stock_timeline", title: "Stock vs promised", sourceId: lastToolResult(req).timelineId }),
      FakeProvider.text("Stock runs out before the first due time."),
    );
    const { events, result } = await turn("Show me the stock timeline");
    const chart = events.find(e => e.event === "chart")!;
    expect(chart.data.spec.kind).toBe("stock_timeline");
    const [reply] = await db.select().from(messages).where(eq(messages.id, result.assistantMessageId));
    expect((reply!.parts as MessagePart[]).some(p => p.type === "chart")).toBe(true);
  });

  it("proposes a plan card from compare_plans and stops once the card is explained", async () => {
    await seedPause();
    fake.enqueue(
      "planner",
      FakeProvider.toolCall("compare_plans", {}),
      req => {
        const plan = (lastToolResult(req).plans as { strategy: string; label: string; actions: unknown[]; saved: unknown[] }[]).find(p => p.actions.length && p.saved.length)!;
        return FakeProvider.toolCall("propose_plan", { strategy: plan.strategy, title: plan.label, actions: plan.actions, rationale: "Keeps the first breach." }, "Here is the plan to approve.");
      },
      FakeProvider.text("must not run"),
    );
    const { events, result } = await turn("What should we do?");
    const rec = events.find(e => e.event === "recommendation")!;
    expect(rec.data.revision).toBe(1);
    expect(fake.pending("planner")).toBe(1);
    const [reply] = await db.select().from(messages).where(eq(messages.id, result.assistantMessageId));
    expect((reply!.parts as MessagePart[]).some(p => p.type === "recommendation" && p.recommendationId === rec.data.recommendationId)).toBe(true);
    expect(reply!.content).toContain("Here is the plan to approve.");
  });

  it("stops after a clarification and accepts its answer once", async () => {
    fake.enqueue("planner", FakeProvider.toolCall("clarification", { question: "Which budget?", options: ["₹500", "₹1200"] }), FakeProvider.text("must not run"));
    const first = await turn("Plan it");
    const card = first.events.find(e => e.event === "clarification")!.data;
    expect(fake.pending("planner")).toBe(1);
    fake.reset();
    fake.enqueue("planner", FakeProvider.text("Using ₹500."));
    const answer = await runPlannerTurn({
      conversation: first.conversation, employee, content: "₹500", answersCardId: card.cardId, emit: () => undefined, signal: new AbortController().signal, db, provider: fake,
    });
    expect(answer.status).toBe("complete");
    await expect(runPlannerTurn({
      conversation: first.conversation, employee, content: "₹1200", answersCardId: card.cardId, emit: () => undefined, signal: new AbortController().signal, db, provider: fake,
    })).rejects.toThrow(/no longer open|already answered/);
  });

  it("falls back to the second model only before any output", async () => {
    process.env.AI_MODEL_AGENT_FALLBACK = "nebius:fallback-model";
    fake.enqueue("planner", () => { throw new Error("primary down"); }, FakeProvider.text("Fallback answer."));
    const { result, events } = await turn("Hello");
    expect(result.status).toBe("complete");
    expect(events.filter(e => e.event === "text.delta").map(e => e.data.text).join("")).toBe("Fallback answer.");
    const [reply] = await db.select().from(messages).where(eq(messages.id, result.assistantMessageId));
    expect(reply!.model).toBe("nebius:fallback-model");
  });

  it("an error after output is saved as error with a friendly message, never the raw error", async () => {
    fake.enqueue("planner", FakeProvider.toolCall("get_risk_overview", {}), () => { throw new Error("provider exploded with secret details"); });
    const { result, events } = await turn("What breaks first?");
    expect(result.status).toBe("error");
    const error = events.find(e => e.event === "error")!;
    expect(error.data.message).toMatch(/Something went wrong/);
    expect(JSON.stringify(events)).not.toMatch(/secret details/);
  });

  it("a stopped turn keeps its partial text and status stopped", async () => {
    const controller = new AbortController();
    fake.enqueue("planner", () => {
      controller.abort();
      return FakeProvider.text("A long answer that is cut off.");
    });
    const { result } = await turn("Explain everything", { signal: controller.signal });
    expect(result.status).toBe("stopped");
    const [reply] = await db.select().from(messages).where(eq(messages.id, result.assistantMessageId));
    expect(reply!.status).toBe("stopped");
  });

  it("history keeps text and action lines, never raw tool results", () => {
    const history = historyToMessages([
      { role: "user", status: "complete", content: "What breaks first?", parts: [] },
      { role: "assistant", status: "complete", content: "PU-216 first.", parts: [{ type: "chart", chartId: "c1", spec: { kind: "stock_timeline", title: "Stock vs promised", sourceId: "c1" } }, { type: "tool", name: "get_risk_overview" }] },
      { role: "system", status: "complete", content: "[event] Data changed.", parts: [] },
      { role: "assistant", status: "error", content: "", parts: [] },
    ]);
    expect(history[0]).toEqual({ role: "user", content: "What breaks first?" });
    expect(history[1]!.content).toMatch(/PU-216 first\.\n\n\[Chart shown: stock timeline "Stock vs promised"/);
    expect(history.at(-1)!.role).toBe("assistant");
    expect(describeActions([{ type: "recommendation", recommendationId: "r1", revision: 2 }])).toMatch(/previousRecommendationId r1/);
  });

  it("parses SSE bodies", () => {
    expect(parseSse(": connected\n\nevent: text.delta\ndata: {\"text\":\"hi\"}\n\n")).toEqual([{ event: "text.delta", data: { text: "hi" } }]);
  });
});

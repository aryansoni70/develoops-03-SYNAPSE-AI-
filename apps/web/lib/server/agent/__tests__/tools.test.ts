import { beforeEach, describe, expect, it } from "vitest";
import { loadOpsData, memoryDb, useDbForTests, writeSeed, type Db } from "@sto/db";
import { PLANNER_TOOL_NAMES, type ChatEventName, type MessagePart } from "@sto/shared";
import { recordDisruption } from "../../disruptions";
import { createConversation } from "../repository";
import { createPlannerTools, FORBIDDEN_TOOL_PATTERNS } from "../tool-registry";
import { runTool, toModelJsonSchema, toolSpecs, type ToolContext } from "../tools";

let db: Db;
let conversationId: string;

beforeEach(async () => {
  db = await memoryDb();
  await writeSeed(db);
  useDbForTests(db);
  conversationId = (await createConversation(db, "E-AARAV")).id;
});

const seedPause = () => recordDisruption({ type: "supplier_shutdown", entityType: "supplier", entityId: "S-CCS", startsAt: "2027-03-25T00:00", days: 7, magnitude: {}, source: "manual" }, "E-AARAV", db);

function context() {
  const events: { event: ChatEventName; data: unknown }[] = [];
  const parts: MessagePart[] = [];
  let cache: ReturnType<typeof loadOpsData> | null = null;
  const t: ToolContext = {
    db,
    employee: { id: "E-AARAV", name: "Manager", role: "manager", locationId: null, locationName: null, email: null, onShift: true },
    conversationId,
    messageId: "00000000-0000-0000-0000-000000000000",
    emit: (event, data) => events.push({ event, data }),
    addPart: p => parts.push(p),
    signal: new AbortController().signal,
    dataVersion: 0,
    data: () => (cache ??= loadOpsData(db)),
  };
  return { t, events, parts };
}

const tools = createPlannerTools();
async function call(name: string, input: unknown, ctx = context()) {
  const result = await runTool(tools, name, input, ctx.t);
  return { ...result, json: JSON.parse(result.content) as Record<string, any>, ...ctx };
}

describe("planner tools", () => {
  it("offers the M5 catalogue with valid JSON schemas and no write tools", () => {
    const names = tools.map(t => t.name);
    for (const name of names) expect(PLANNER_TOOL_NAMES).toContain(name);
    for (const expected of ["get_risk_overview", "list_orders", "get_order", "get_inventory", "get_stock_timeline", "list_suppliers", "list_options", "get_customer", "list_customers", "find_employees", "list_vehicles", "get_decisions", "list_disruptions", "compare_plans", "simulate_change", "score_customers", "display_chart", "display_table", "update_brief", "clarification", "suggest_follow_ups"]) {
      expect(names).toContain(expected);
    }
    for (const name of names) for (const pattern of FORBIDDEN_TOOL_PATTERNS) expect(pattern.test(name)).toBe(false);
    for (const spec of toolSpecs(tools)) {
      expect(spec.inputSchema.type).toBe("object");
      expect(spec.description.length).toBeGreaterThan(20);
    }
    expect(toModelJsonSchema(tools[0]!.input)).not.toHaveProperty("$schema");
  });

  it("get_risk_overview: none at risk on the seed, the first breach after the pause, step label emitted", async () => {
    const calm = await call("get_risk_overview", {});
    expect(calm.isError).toBe(false);
    expect(calm.json.kpis.ordersAtRisk).toBe(0);
    expect(calm.events[0]).toEqual({ event: "step", data: { label: "Checking what breaks first", tool: "get_risk_overview" } });
    expect(calm.parts[0]).toMatchObject({ type: "step", status: "done" });

    await seedPause();
    const r = await call("get_risk_overview", {});
    expect(r.json.kpis.ordersAtRisk).toBe(3);
    expect(r.json.kpis.unitsShort).toBe(22);
    expect(r.json.kpis.firstBreach.orderId).toBe("PU-216");
    expect(r.json.atRiskOrders[0]).toMatchObject({ orderId: "PU-216", dueLabel: expect.stringMatching(/\d+ \w{3}, \d{2}:\d{2}/) });
    expect(r.json.activeDisruptions).toHaveLength(1);
    expect(typeof r.json.dataVersion).toBe("number");
    // Never contact details outside get_customer.
    expect(r.content).not.toMatch(/@|\+91/);
  });

  it("returns invalid input and unknown ids to the model as error results, never throws", async () => {
    const bad = await call("get_order", { orderId: 42 });
    expect(bad.isError).toBe(true);
    expect(bad.json.error).toBe("invalid input");
    const missing = await call("get_order", { orderId: "PU-999" });
    expect(missing.isError).toBe(true);
    expect(missing.json.error).toMatch(/No order PU-999\. Use list_orders/);
    expect(missing.parts[0]).toMatchObject({ type: "step", status: "error" });
    expect((await call("nope", {})).isError).toBe(true);
    expect((await call("get_stock_timeline", { locationId: "L-NOPE", productId: "P-NOPE" })).isError).toBe(true);
    expect((await call("list_orders", { limit: 500 })).isError).toBe(true);
    expect((await call("display_chart", { kind: "stock_timeline", title: "x", sourceId: "made-up" })).json.error).toMatch(/get_stock_timeline/);
  });

  it("read tools answer on the seed and paginate", async () => {
    await seedPause();
    const orders = await call("list_orders", { status: "all", limit: 2 });
    expect(orders.json.items).toHaveLength(2);
    expect(orders.json.total).toBeGreaterThan(2);
    expect(orders.json.cursor).toBe("2");
    const next = await call("list_orders", { status: "all", limit: 2, cursor: "2" });
    expect(next.json.items[0].orderId).not.toBe(orders.json.items[0].orderId);
    const atRisk = await call("list_orders", { status: "at_risk" });
    expect(atRisk.json.total).toBe(3);

    const order = await call("get_order", { orderId: "PU-216" });
    expect(order.json.projection.atRisk).toBe(true);
    expect(order.json.projection.short).toBeGreaterThan(0);

    expect((await call("get_inventory", {})).json.items.length).toBeGreaterThan(0);
    const suppliers = await call("list_suppliers", { status: "paused" });
    expect(suppliers.json.items.map((s: { id: string }) => s.id)).toContain("S-CCS");
    const options = await call("list_options", {});
    expect(options.json.items.some((o: { landsInTimeFor: string[] }) => o.landsInTimeFor.length > 0)).toBe(true);
    const customer = await call("get_customer", { customerId: order.json.customer.id });
    expect(customer.json.contact).toHaveProperty("phone");
    expect(customer.json.priorityScore.total).toBeGreaterThan(0);
    expect((await call("list_customers", { hasOrdersAtRisk: true })).json.total).toBeGreaterThan(0);
    expect((await call("find_employees", { role: "warehouse_supervisor" })).json.items.length).toBeGreaterThan(0);
    expect((await call("list_vehicles", {})).json.items.length).toBeGreaterThan(0);
    expect((await call("get_decisions", {})).json.recommendations).toEqual([]);
    expect((await call("list_disruptions", { status: "active" })).json.items[0].effects).not.toBe("none");
  });

  it("compare_plans agrees with the engine at ₹500 and stores a chart source; simulate_change never saves", async () => {
    await seedPause();
    const before = await loadOpsData(db);
    const cmp = await call("compare_plans", { budget: 500 });
    expect(cmp.isError).toBe(false);
    const cost = (s: string) => cmp.json.plans.find((p: { strategy: string }) => p.strategy === s).cost;
    expect(cost("most-orders")).toBe(300);
    expect(cost("earliest-deadline")).toBe(360);
    expect(cmp.json.tradeoff.text).toMatch(/₹/);
    expect(cmp.json.chartSourceId).toMatch(/^[0-9a-f-]{36}$/);

    const sim = await call("simulate_change", { changes: [{ kind: "budget", value: 0 }] });
    expect(sim.isError).toBe(false);
    expect(sim.json.saved).toBe(false);
    expect(sim.json.plan.after.cost).toBe(0);
    const badSim = await call("simulate_change", { changes: [{ kind: "order_due", id: "PU-999", value: "2027-03-26T12:00" }] });
    expect(badSim.isError).toBe(true);

    const scores = await call("score_customers", { weights: { tier: 0 } });
    expect(scores.json.items[0]).toHaveProperty("previousRank");
    // Analysis tools leave operational data untouched.
    const after = await loadOpsData(db);
    expect(after).toEqual(before);
  });

  it("stock timeline → display_chart emits a chart part; UI tools emit their events", async () => {
    await seedPause();
    const risk = await call("get_risk_overview", {});
    const fb = risk.json.atRiskOrders[0];
    const ctx = context();
    const tl = await call("get_stock_timeline", { locationId: fb.locationId, productId: (await call("get_order", { orderId: fb.orderId })).json.productId }, ctx);
    expect(tl.json.timelineId).toMatch(/^[0-9a-f-]{36}$/);
    expect(tl.json.preview.length).toBeLessThanOrEqual(5);
    expect(tl.json.firstShortfall).not.toBeNull();
    const chart = await call("display_chart", { kind: "stock_timeline", title: "Stock vs promised", sourceId: tl.json.timelineId }, ctx);
    expect(chart.isError).toBe(false);
    expect(ctx.events.some(e => e.event === "chart")).toBe(true);
    expect(ctx.parts.some(p => p.type === "chart" && p.chartId === tl.json.timelineId)).toBe(true);
    const wrongKind = await call("display_chart", { kind: "bar", title: "x", sourceId: tl.json.timelineId }, ctx);
    expect(wrongKind.isError).toBe(true);

    const table = await call("display_table", { title: "At risk", columns: [{ key: "orderId", label: "Order" }], rows: [{ orderId: "PU-216", secret: "x" }] }, ctx);
    expect(table.json.rows).toBe(1);
    expect(ctx.parts.find(p => p.type === "table")).toMatchObject({ rows: [{ orderId: "PU-216" }] });

    const disruptionId = risk.json.activeDisruptions[0].id;
    const brief = await call("update_brief", { disruptionId, summary: "Three orders at risk.", tab: "plans" }, ctx);
    expect(brief.isError).toBe(false);
    expect(ctx.events.some(e => e.event === "brief.update")).toBe(true);
    const clar = await call("clarification", { question: "Which budget?", options: ["₹500", "₹1200"] }, ctx);
    expect(clar.json.cardId).toMatch(/^[0-9a-f-]{36}$/);
    await call("suggest_follow_ups", { suggestions: ["What if the budget is ₹500?"] }, ctx);
    expect(ctx.parts.map(p => p.type)).toEqual(expect.arrayContaining(["clarification", "follow_ups", "brief"]));
    expect((await call("clarification", { question: "x", options: ["only one"] })).isError).toBe(true);
  });
});

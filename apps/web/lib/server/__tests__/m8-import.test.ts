import { beforeEach, describe, expect, it } from "vitest";
import { FakeProvider, type CompletionRequest } from "@sto/agent";
import { auditLog, customers, eq, imports, inventory, loadOpsData, memoryDb, messages, orders, recommendations, useDbForTests, writeSeed, type Db } from "@sto/db";
import type { ChatEventName, MessagePart } from "@sto/shared";
import { createConversation } from "../agent/repository";
import { runPlannerTurn } from "../agent/run-turn";
import { createPlannerTools } from "../agent/tool-registry";
import { runTool, type ToolContext } from "../agent/tools";
import { recordDisruption } from "../disruptions";
import { commitImport, createUpload, inspectUpload, getImportData, listImports, parseCsv, previewImport } from "../import";
import { loadEmployee, type SessionEmployee } from "../session";

let db: Db;
let manager: SessionEmployee;
let purchasing: SessionEmployee;
let shop: SessionEmployee;

beforeEach(async () => {
  db = await memoryDb();
  await writeSeed(db);
  useDbForTests(db);
  const data = await loadOpsData(db);
  const by = (role: string) => loadEmployee(data.employees.find(e => e.role === role)!.id).then(e => e!);
  manager = await by("manager");
  purchasing = await by("purchasing");
  shop = await by("shop_staff");
});

/** 10 rows with headers the schema does not use; two rows are bad. One customer already exists. */
async function customersCsv() {
  const data = await loadOpsData(db);
  const existing = data.customers[0]!;
  return [
    "Account,Segment,Since,Mobile",
    "Acme Retail,Gold,2019-04-01,98260 00001",
    "Bright Mobiles,standard,12/05/2021,98260 00002",
    `${existing.name},strategic,2015,`,
    "Cobalt Traders,VIP,2018,98260 00004",
    "Delta Gadgets,silver,2022-01-15,98260 00005",
    "Echo Electronics,key,not a date,98260 00006",
    "Foxtrot Stores,nonsense,2020,98260 00007",
    "Gamma Wireless,key,2017,98260 00008",
    "Helix Cables,standard,2023,\"98260 00009\"",
    "India Imports,key,2016-08-30,98260 00010",
  ].join("\n");
}

describe("M8 CSV parsing", () => {
  it("handles a BOM, quoted commas, repeated headers and blank lines; refuses empty or oversized files", () => {
    const parsed = parseCsv('﻿Name,Name,Notes\r\n"Doe, Jane",x,"said ""hi"""\r\n\r\n');
    expect(parsed.headers).toEqual(["Name", "Name (2)", "Notes"]);
    expect(parsed.rows).toEqual([{ Name: "Doe, Jane", "Name (2)": "x", Notes: 'said "hi"' }]);
    expect(() => parseCsv("A,B\n")).toThrow(/no rows/);
    expect(() => parseCsv("")).toThrow(/no header/);
    expect(() => parseCsv("a\n" + "x\n".repeat(50_001))).toThrow(/limit is 50,001|limit is 50/);
    expect(() => parseCsv("a\n" + "x".repeat(5 * 1024 * 1024 + 1))).toThrow(/larger than 5 MB/);
  });
});

describe("M8 import: customers with odd headers", () => {
  it("previews with the guessed table and mapping, reports bad rows, commits the rest and is not repeatable", async () => {
    const csv = await customersCsv();
    const upload = await createUpload({ filename: "crm.csv", content: csv }, manager, db);
    expect(upload).toMatchObject({ rowCount: 10, guessedTarget: "customers" });
    expect(upload.sample).toHaveLength(5);

    const preview = await previewImport({ importId: upload.importId }, manager, db);
    expect(preview.target).toBe("customers");
    expect(preview.mapping).toEqual({ Account: "name", Segment: "tier", Since: "customerSince", Mobile: "phone" });
    expect(preview.problems).toEqual([]);
    expect(preview.rowsOk).toBe(8);
    expect(preview.rowsFailed).toBe(2);
    expect(preview.errors.map(e => [e.line, e.field])).toEqual([[7, "customerSince"], [8, "tier"]]);
    expect(preview.previewRows).toHaveLength(5);
    expect(preview.newCount).toBe(7);
    expect(preview.updateCount).toBe(1);

    const before = await loadOpsData(db);
    const result = await commitImport({ importId: upload.importId, target: "customers", mapping: preview.mapping }, manager, db);
    expect(result).toMatchObject({ inserted: 7, updated: 1, failed: 2 });
    const after = await loadOpsData(db);
    expect(after.customers).toHaveLength(before.customers.length + 7);
    const rows = await db.select().from(customers);
    const acme = rows.find(c => c.name === "Acme Retail")!;
    expect(acme).toMatchObject({ tier: "key", customerSince: "2019-04-01", phone: "98260 00001", preferredChannel: "phone", marginPct: 0 });
    expect(after.customers.find(c => c.name === "Cobalt Traders")!.tier).toBe("strategic");
    // The matching customer was updated with what the file gave and nothing else.
    const original = (await db.select().from(customers)).find(c => c.id === before.customers[0]!.id)!;
    expect(original).toMatchObject({ tier: "strategic", customerSince: "2015" });
    expect(original.phone).not.toBe(null); // the file's empty Mobile cell did not erase the stored phone
    expect(original.lifetimeRevenue).toBeGreaterThan(0);
    expect(after.customers.some(c => c.name === "Echo Electronics" || c.name === "Foxtrot Stores")).toBe(false);

    expect(after.settings.dataVersion).toBe(before.settings.dataVersion + 1);
    const [row] = await db.select().from(imports).where(eq(imports.id, upload.importId));
    expect(row).toMatchObject({ status: "committed", rowsOk: 8, rowsFailed: 2 });
    expect((row!.errors as unknown[]).length).toBe(2);
    expect((await db.select().from(auditLog).where(eq(auditLog.action, "import.committed"))).length).toBe(1);
    await expect(commitImport({ importId: upload.importId, target: "customers", mapping: preview.mapping }, manager, db)).rejects.toThrow(/already imported/);
    expect((await previewImport({ importId: upload.importId }, manager, db)).status).toBe("committed");
    const data = await getImportData(upload.importId, manager, db);
    expect(data).toMatchObject({ available: true, rowCount: 10, truncated: false });
    expect(data.rows.filter(r => r.skipped).map(r => r.line)).toEqual([7, 8]);

    // The same file again updates instead of duplicating.
    const again = await createUpload({ filename: "crm.csv", content: csv }, manager, db);
    const second = await commitImport({ importId: again.importId, target: "customers", mapping: preview.mapping }, manager, db);
    expect(second).toMatchObject({ inserted: 0, updated: 8, failed: 2 });
    expect((await loadOpsData(db)).customers).toHaveLength(after.customers.length);
    expect((await listImports(manager, db)).length).toBe(2);
  });

  it("a changed mapping or table is re-checked; a bad mapping and a wrong role are refused", async () => {
    const upload = await createUpload({ filename: "x.csv", content: await customersCsv() }, manager, db);
    const swapped = await previewImport({ importId: upload.importId, target: "customers", mapping: { Account: "name", Segment: "notes" } }, manager, db);
    expect(swapped.rowsFailed).toBe(0);
    expect(swapped.rowsOk).toBe(10);
    const noName = await previewImport({ importId: upload.importId, target: "customers", mapping: { Segment: "tier" } }, manager, db);
    expect(noName.problems[0]).toMatch(/required field "Name"/);
    expect(noName.rowsOk).toBe(0);
    await expect(commitImport({ importId: upload.importId, target: "customers", mapping: { Segment: "tier" } }, manager, db)).rejects.toThrow(/required field/);
    const asEmployees = await previewImport({ importId: upload.importId, target: "employees" }, manager, db);
    expect(asEmployees.problems.join(" ")).toMatch(/Role/);
    await expect(previewImport({ importId: upload.importId, target: "bananas" }, manager, db)).rejects.toThrow(/cannot be imported/);

    await expect(commitImport({ importId: upload.importId, target: "customers", mapping: swapped.mapping }, purchasing, db)).rejects.toThrow(/not found|belongs to someone else|Only manager/i);
    const mine = await createUpload({ filename: "mine.csv", content: await customersCsv() }, purchasing, db);
    await expect(commitImport({ importId: mine.importId, target: "customers", mapping: swapped.mapping }, purchasing, db)).rejects.toThrow(/Only manager can import customers/);
    await expect(previewImport({ importId: upload.importId }, shop, db)).rejects.toThrow(/belongs to someone else/);
    await expect(previewImport({ importId: "nope" }, manager, db)).rejects.toThrow(/No such import/);
  });

  it("importing makes open plan cards stale", async () => {
    const data = await loadOpsData(db);
    const supplier = data.suppliers.find(s => data.shipments.some(sh => sh.supplierId === s.id && sh.status === "scheduled"))!;
    const d = (await recordDisruption({ type: "supplier_shutdown", entityType: "supplier", entityId: supplier.id, startsAt: `${data.settings.horizonStart}T00:00`, days: 7, magnitude: {}, source: "manual" }, manager.id, db)).disruption;
    const conversation = await createConversation(db, manager.id, { disruptionId: d.id });
    const tools = createPlannerTools();
    const ctx: ToolContext = { db, employee: manager, conversationId: conversation.id, messageId: null as unknown as string, disruptionId: d.id, emit: () => undefined, addPart: () => undefined, signal: new AbortController().signal, dataVersion: 0, data: () => loadOpsData(db) };
    const cmp = JSON.parse((await runTool(tools, "compare_plans", {}, ctx)).content);
    const plan = cmp.plans.find((p: any) => p.actions.length && p.saved.length);
    const proposed = await runTool(tools, "propose_plan", { strategy: plan.strategy, title: plan.label, actions: plan.actions, rationale: "x" }, ctx);
    const cardId = JSON.parse(proposed.content).recommendationId as string;
    const upload = await createUpload({ filename: "c.csv", content: "Account\nOnly One Ltd" }, manager, db);
    await commitImport({ importId: upload.importId, target: "customers", mapping: { Account: "name" } }, manager, db);
    const [card] = await db.select().from(recommendations).where(eq(recommendations.id, cardId));
    expect(card!.status).toBe("stale");
  });
});

describe("M8 import: orders and inventory", () => {
  it("orders resolve customer, shop and product by name and default the price; inventory updates in place", async () => {
    const data = await loadOpsData(db);
    const customer = data.customers[0]!;
    const location = data.locations.find(l => l.kind === "shop")!;
    const product = data.products[0]!;
    const csv = ["Client,Shop,Qty,Deadline", `${customer.name},${location.name},4,2027-03-30 15:30`, `Nobody Ltd,${location.name},4,2027-03-30 15:30`, `${customer.id},${location.id},0,2027-03-30 15:30`].join("\n");
    const up = await createUpload({ filename: "orders.csv", content: csv }, manager, db);
    const pv = await previewImport({ importId: up.importId }, manager, db);
    expect(pv.target).toBe("orders");
    expect(pv.problems).toEqual([]); // one product: no Product column needed
    expect(pv.errors.map(e => e.field)).toEqual(["customer", "units"]);
    const result = await commitImport({ importId: up.importId, target: "orders", mapping: pv.mapping }, manager, db);
    expect(result).toMatchObject({ inserted: 1, failed: 2 });
    const created = (await db.select().from(orders)).filter(o => !data.orders.some(x => x.id === o.id));
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ customerId: customer.id, locationId: location.id, productId: product.id, units: 4, due: "2027-03-30T15:30", unitPrice: product.unitPrice, status: "open" });

    const stock = data.inventory[0]!;
    const inv = await createUpload({ filename: "stock.csv", content: `Site,Stock\n${data.locations.find(l => l.id === stock.locationId)!.name},${stock.onHand + 7}` }, manager, db);
    const ipv = await previewImport({ importId: inv.importId }, manager, db);
    expect(ipv.target).toBe("inventory");
    await commitImport({ importId: inv.importId, target: "inventory", mapping: ipv.mapping }, manager, db);
    const [row] = await db.select().from(inventory).where(eq(inventory.locationId, stock.locationId));
    expect(row!.onHand).toBe(stock.onHand + 7);
    expect(row!.reserved).toBe(stock.reserved);
  });
});

describe("M8 agent tools and chat turn", () => {
  function ctxFor(conversationId: string) {
    const events: { event: ChatEventName; data: unknown }[] = [];
    const parts: MessagePart[] = [];
    const t: ToolContext = { db, employee: manager, conversationId, messageId: null as unknown as string, disruptionId: null, emit: (event, data) => events.push({ event, data }), addPart: p => parts.push(p), signal: new AbortController().signal, dataVersion: 0, data: () => loadOpsData(db) };
    return { t, events, parts };
  }

  it("inspect_upload shows only a sample; propose_import_mapping validates, saves the mapping and shows the card", async () => {
    const conversation = await createConversation(db, manager.id);
    const upload = await createUpload({ filename: "crm.csv", content: await customersCsv(), conversationId: conversation.id }, manager, db);
    const tools = createPlannerTools();
    const ctx = ctxFor(conversation.id);
    const seen = await runTool(tools, "inspect_upload", { importId: upload.importId }, ctx.t);
    const info = JSON.parse(seen.content);
    expect(info).toMatchObject({ rowCount: 10, headers: ["Account", "Segment", "Since", "Mobile"], guessedTarget: "customers" });
    expect(info.sample).toHaveLength(5);
    expect(seen.content).not.toContain("India Imports"); // row 10 is never shown to the model

    const bad = await runTool(tools, "propose_import_mapping", { importId: upload.importId, target: "customers", mapping: { Company: "name" } }, ctx.t);
    expect(bad.isError).toBe(true);
    expect(bad.content).toContain("no column");
    expect(bad.content).toContain("Company");
    expect(bad.content).toContain("Headers in the file: Account, Segment, Since, Mobile");
    const wrongTable = await runTool(tools, "propose_import_mapping", { importId: upload.importId, target: "stock", mapping: {} }, ctx.t);
    expect(wrongTable.isError).toBe(true);

    const ok = await runTool(tools, "propose_import_mapping", { importId: upload.importId, target: "customers", mapping: { Account: "name", Segment: "tier", Since: "customerSince", Mobile: "phone" } }, ctx.t);
    expect(ok.isError).toBe(false);
    expect(JSON.parse(ok.content)).toMatchObject({ shown: true, rowsOk: 8, rowsFailed: 2, newRows: 7, updatedRows: 1 });
    expect(ctx.events.map(e => e.event)).toContain("import_mapping");
    expect(ctx.parts.find(p => p.type === "import_mapping")).toMatchObject({ type: "import_mapping", importId: upload.importId, target: "customers" });
    expect(await db.select().from(customers).where(eq(customers.name, "Acme Retail"))).toHaveLength(0); // nothing written yet
    const [row] = await db.select().from(imports).where(eq(imports.id, upload.importId));
    expect(row!.status).toBe("previewed");
    expect((await inspectUpload(upload.importId, manager, db)).importId).toBe(upload.importId);
  });

  it("a chat turn inspects the file, proposes the mapping and stops; confirming imports and tells the chat", async () => {
    const fake = new FakeProvider();
    const conversation = await createConversation(db, manager.id);
    const upload = await createUpload({ filename: "crm.csv", content: await customersCsv(), conversationId: conversation.id }, manager, db);
    const lastResult = (req: CompletionRequest) => {
      for (const m of [...req.messages].reverse()) {
        if (typeof m.content === "string") continue;
        const b = [...m.content].reverse().find(x => x.type === "tool_result");
        if (b && b.type === "tool_result") return JSON.parse(b.content);
      }
      throw new Error("no tool result");
    };
    fake.enqueue(
      "planner",
      FakeProvider.toolCall("inspect_upload", { importId: upload.importId }),
      req => {
        const info = lastResult(req);
        return FakeProvider.toolCall("propose_import_mapping", { importId: info.importId, target: info.guessedTarget, mapping: info.guessedMapping }, "I matched your columns.");
      },
      FakeProvider.text("must not run"),
    );
    const events: { event: ChatEventName; data: any }[] = [];
    const result = await runPlannerTurn({
      conversation, employee: manager, content: `Import this.\n\n(Attached file: crm.csv, importId ${upload.importId})`,
      emit: (event, data) => events.push({ event, data }), signal: new AbortController().signal, db, provider: fake,
    });
    expect(result.status).toBe("complete");
    expect(events.find(e => e.event === "import_mapping")!.data).toMatchObject({ importId: upload.importId, target: "customers" });
    expect(fake.pending("planner")).toBe(1); // the turn ended on the card
    const [reply] = await db.select().from(messages).where(eq(messages.id, result.assistantMessageId));
    expect((reply!.parts as MessagePart[]).some(p => p.type === "import_mapping")).toBe(true);

    const preview = await previewImport({ importId: upload.importId }, manager, db);
    await commitImport({ importId: upload.importId, target: "customers", mapping: preview.mapping }, manager, db);
    const all = await db.select().from(messages).where(eq(messages.conversationId, conversation.id));
    const note = all.find(m => m.role === "system" && m.content.includes("imported crm.csv"))!;
    expect(note.content).toMatch(/7 new and 1 updated customers, 2 rows skipped/);
    expect((note.parts as MessagePart[])[0]).toMatchObject({ type: "event", kind: "import.committed" });
  });
});

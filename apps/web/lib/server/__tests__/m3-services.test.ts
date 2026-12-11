import { beforeEach, describe, expect, it } from "vitest";
import { loadOpsData, memoryDb, useDbForTests, writeSeed, type Db } from "@sto/db";
import { getBoard } from "../board";
import { listDisruptions, recordDisruption, resolveDisruption } from "../disruptions";
import { createOrder, nextOrderId, patchEntity } from "../entities";
import { patchSettings } from "../settings";
import { listActivity } from "../activity";

let db: Db;

beforeEach(async () => {
  db = await memoryDb();
  await writeSeed(db);
  useDbForTests(db);
});

const seedPause = () => recordDisruption({ type: "supplier_shutdown", entityType: "supplier", entityId: "S-CCS", startsAt: "2027-03-25T00:00", days: 7, magnitude: {}, source: "manual" }, "E-AARAV", db);

describe("M3 services", () => {
  it("records the supplier pause, shows the first breach, and resolving restores the projection", async () => {
    const before = await getBoard({}, db);
    expect(before.kpis.ordersAtRisk).toBe(0);
    const { disruption, effects, dataVersion } = await seedPause();
    expect(effects.length).toBeGreaterThan(0);
    expect(dataVersion).toBeGreaterThan(before.dataVersion);
    const after = await getBoard({ disruptionId: disruption.id }, db);
    expect(after.disruption?.id).toBe(disruption.id);
    expect(after.kpis.ordersAtRisk).toBe(3);
    expect(after.kpis.unitsShort).toBe(22);
    expect(after.kpis.firstBreach?.orderId).toBe("PU-216");
    expect(after.timelines.some(t => t.points.some(p => p.short > 0))).toBe(true);

    await resolveDisruption(disruption.id, "E-AARAV", db);
    const restored = await getBoard({}, db);
    expect(restored.kpis.ordersAtRisk).toBe(0);
    expect((await loadOpsData(db)).suppliers.find(s => s.id === "S-CCS")?.status).toBe("active");
    expect((await listDisruptions())[0]?.status).toBe("resolved");
  });

  it("edits update the projection immediately and plans disagree at ₹500", async () => {
    await seedPause();
    await patchSettings({ disruptionBudget: 500 }, "E-AARAV");
    const board = await getBoard({}, db);
    const plan = (s: string) => board.comparison.plans.find(p => p.strategy === s)!;
    expect(plan("most-orders").cost).toBe(300);
    expect(plan("earliest-deadline").cost).toBe(360);
    expect(plan("most-orders").saved.sort()).not.toEqual(plan("earliest-deadline").saved.sort());
    expect(board.comparison.tradeoff?.text).toMatch(/₹/);

    const { value } = await patchEntity("orders", "PU-216", { due: "2027-03-30T12:00" }, "E-AARAV");
    expect(value.due).toBe("2027-03-30T12:00");
    const moved = await getBoard({}, db);
    expect(moved.orders.find(o => o.orderId === "PU-216")?.due).toBe("2027-03-30T12:00");
    expect(moved.kpis.firstBreach?.orderId).not.toBe("PU-216");
  });

  it("rejects bad patches and unknown rows", async () => {
    await expect(patchEntity("orders", "PU-216", { due: "tomorrow" }, "E-AARAV")).rejects.toThrow(/local time/);
    await expect(patchEntity("orders", "NOPE", { units: 2 }, "E-AARAV")).rejects.toThrow(/not found/);
    await expect(patchEntity("inventory", `${(await loadOpsData(db)).inventory[0]!.locationId}:${(await loadOpsData(db)).inventory[0]!.productId}`, { reserved: 9999 }, "E-AARAV")).rejects.toThrow(/Reserved/);
    await expect(patchEntity("options", "Q-31", { color: "red" }, "E-AARAV")).rejects.toThrow();
  });

  it("filters the board and lists activity newest first", async () => {
    await seedPause();
    const data = await loadOpsData(db);
    const shop = data.orders[0]!.locationId;
    const filtered = await getBoard({ locationId: shop }, db);
    expect(filtered.orders.every(o => o.locationId === shop)).toBe(true);
    expect(filtered.timelines.every(t => t.locationId === shop)).toBe(true);
    const strategic = await getBoard({ tier: "strategic" }, db);
    expect(strategic.orders.every(o => o.tier === "strategic")).toBe(true);
    await patchEntity("options", "Q-31", { capacity: 12 }, "E-NEHA");
    const activity = await listActivity();
    expect(activity[0]?.text).toMatch(/Q-31/);
  });

  it("adds an order with the next id", async () => {
    expect(nextOrderId(["PU-216", "PU-219", "PU-218"])).toBe("PU-220");
    const data = await loadOpsData(db);
    const o = data.orders[0]!;
    const { value } = await createOrder({ customerId: o.customerId, productId: o.productId, locationId: o.locationId, units: 3, due: "2027-03-28T10:00" }, "E-AARAV");
    expect((await loadOpsData(db)).orders.some(x => x.id === value.id)).toBe(true);
  });
});

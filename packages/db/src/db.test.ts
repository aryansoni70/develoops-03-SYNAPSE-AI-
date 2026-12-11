import { describe, expect, it } from "vitest";
import { project } from "@sto/shared";
import { memoryDb } from "./client.ts";
import { bumpDataVersion, loadOpsData } from "./ops.ts";
import { isSeeded, seedOpsData, writeSeed } from "./seed/index.ts";

describe("database", () => {
  it("migrates, seeds idempotently and loads the same data the engine tests use", async () => {
    const db = await memoryDb();
    expect(await isSeeded(db)).toBe(false);
    await writeSeed(db);
    await writeSeed(db);
    const data = await loadOpsData(db);
    const seed = seedOpsData();
    expect(data.orders.map(o => o.id)).toEqual(seed.orders.map(o => o.id));
    expect(data.options.map(o => o.id).sort()).toEqual(seed.options.map(o => o.id).sort());
    expect(data.employees).toHaveLength(7);
    expect(project(data).every(p => !p.atRisk)).toBe(true);
  }, 60_000);

  it("bumps the data version", async () => {
    const db = await memoryDb();
    await writeSeed(db);
    const v = (await loadOpsData(db)).settings.dataVersion;
    expect(await bumpDataVersion(db)).toBe(v + 1);
  }, 60_000);
});

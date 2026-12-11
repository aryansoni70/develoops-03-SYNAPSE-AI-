/**
 * Live golden run (docs/10): plays each fixture in packages/agent/golden through the real planner
 * with the live model on a freshly seeded in-memory database, grades the transcript with
 * `gradeTranscript` and prints a pass/fail table. Manual only: `pnpm --filter @sto/web agent:golden`
 * (optionally `GOLDEN_ONLY=first-breach,hindi`).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { goldenFixtureSchema, gradeTranscript, type CheckResult, type GoldenFixture, type Transcript, type TranscriptTurn } from "@sto/agent";
import { eq, memoryDb, recommendationRevisions, recommendations, settings, SETTINGS_ID, useDbForTests, writeSeed, type Db } from "@sto/db";
import { recordDisruption, recordDisruptionSchema } from "@/lib/server/disruptions";
import { patchEntity } from "@/lib/server/entities";
import { createConversation } from "@/lib/server/agent/repository";
import { runPlannerTurn } from "@/lib/server/agent/run-turn";
import { createPlannerTools } from "@/lib/server/agent/tool-registry";
import { patchSettings } from "@/lib/server/settings";

// GOLDEN_DIR: comma-separated folders under packages/agent (default "golden").
const dirs = (process.env.GOLDEN_DIR ?? "golden").split(",").map(d => path.resolve(__dirname, "../../../packages/agent", d.trim()));
const only = (process.env.GOLDEN_ONLY ?? "").split(",").map(s => s.trim()).filter(Boolean);
const fixtures: GoldenFixture[] = dirs
  .flatMap(dir => readdirSync(dir).filter(f => f.endsWith(".json")).map(f => path.join(dir, f)))
  .map(f => goldenFixtureSchema.parse(JSON.parse(readFileSync(f, "utf8"))))
  .filter(f => !only.length || only.includes(f.id));

const employee = { id: "E-AARAV", name: "Manager", role: "manager" as const, locationId: null, locationName: null, email: null, onShift: true };
const report: { id: string; title: string; results: CheckResult[]; error?: string; tools?: string; seconds?: number; query?: string }[] = [];

async function dataVersion(db: Db): Promise<number> {
  const [row] = await db.select({ v: settings.dataVersion }).from(settings).where(eq(settings.id, SETTINGS_ID));
  return row!.v;
}

async function play(f: GoldenFixture): Promise<Transcript> {
  const db = await memoryDb();
  await writeSeed(db);
  useDbForTests(db);
  if (f.setup.disruption) await recordDisruption(recordDisruptionSchema.parse({ ...f.setup.disruption, source: "manual" }), employee.id, db);
  if (f.setup.budget !== undefined) await patchSettings({ disruptionBudget: f.setup.budget }, employee.id);
  for (const id of f.setup.lockedOrderIds) await patchEntity("orders", id, { locked: true }, employee.id);

  const conversation = await createConversation(db, employee.id);
  const calls: TranscriptTurn["toolCalls"] = [];
  // Wrap every tool so the transcript holds what the model was shown.
  const tools = createPlannerTools().map(t => ({
    ...t,
    run: async (input: never, ctx: never) => {
      try {
        const result = await t.run(input, ctx);
        calls.push({ name: t.name, input, output: t.toModelOutput ? t.toModelOutput(result) : JSON.stringify(result), isError: false });
        return result;
      } catch (err) {
        calls.push({ name: t.name, input, output: err instanceof Error ? err.message : String(err), isError: true });
        throw err;
      }
    },
  }));

  const before = await dataVersion(db);
  const turns: TranscriptTurn[] = [];
  for (const turn of f.turns) {
    const start = calls.length;
    let reply = "";
    const cards: TranscriptTurn["cards"] = [];
    const result = await runPlannerTurn({
      conversation,
      employee,
      content: turn.user,
      tools,
      db,
      signal: new AbortController().signal,
      emit: (event, data) => {
        const d = data as Record<string, any>;
        if (event === "text.delta") reply += d.text;
        if (event === "recommendation") cards.push({ kind: "recommendation", strategy: String(d.recommendationId), saved: [] });
        if (event === "clarification") cards.push({ kind: "clarification", options: d.options });
        if (event === "chart") cards.push({ kind: "chart" });
        if (event === "table") cards.push({ kind: "table" });
      },
    });
    if (result.status === "error") throw new Error("the reply ended in an error");
    turns.push({ user: turn.user, reply, toolCalls: calls.slice(start), cards });
  }
  // Which orders each proposed plan saves, read from the stored revision.
  const recs = await db.select().from(recommendations);
  const revs = await db.select().from(recommendationRevisions);
  for (const t of turns) for (const c of t.cards) if (c.kind === "recommendation") {
    const rec = recs.find(r => r.id === c.strategy);
    const rev = revs.filter(r => r.recommendationId === rec?.id).sort((x, y) => y.revision - x.revision)[0];
    c.saved = ((rev?.impact ?? {}) as { saved?: string[] }).saved ?? [];
    c.strategy = rec?.strategy ?? c.strategy;
  }
  return { fixtureId: f.id, turns, dataVersionBefore: before, dataVersionAfter: await dataVersion(db) };
}

describe("golden conversations (live model)", () => {
  for (const f of fixtures) {
    it(f.id, async () => {
      try {
        const started = Date.now();
        const transcript = await play(f);
        const results = gradeTranscript(f, transcript);
        const tools = transcript.turns.flatMap(t => t.toolCalls.map(c => (c.isError ? `${c.name}✗` : c.name))).join(" → ") || "(none)";
        report.push({ id: f.id, title: f.title, results, tools, seconds: Math.round((Date.now() - started) / 1000), query: f.turns[0]!.user });
        const failed = results.filter(r => !r.ok);
        expect(failed, failed.map(r => `${r.check}${r.detail ? ` (${r.detail})` : ""}`).join("\n")).toEqual([]);
      } catch (err) {
        if (!report.some(r => r.id === f.id)) report.push({ id: f.id, title: f.title, results: [], error: err instanceof Error ? err.message : String(err) });
        throw err;
      }
    });
  }
});

afterAll(() => {
  const lines = ["| Fixture | Query | Tools called (✗ = tool error) | Time | Result | Checks |", "|---|---|---|---|---|---|"];
  for (const r of report) {
    const failed = r.results.filter(c => !c.ok);
    const ok = !r.error && failed.length === 0;
    lines.push(`| ${r.id} | ${r.query ?? ""} | ${r.tools ?? ""} | ${r.seconds ?? "?"} s | ${ok ? "PASS" : "FAIL"} | ${r.error ? `error: ${r.error}` : `${r.results.length - failed.length}/${r.results.length}${failed.length ? "; failed: " + failed.map(c => c.check).join("; ") : ""}`} |`);
  }
  const out = lines.join("\n");
  console.log("\n" + out + "\n");
});

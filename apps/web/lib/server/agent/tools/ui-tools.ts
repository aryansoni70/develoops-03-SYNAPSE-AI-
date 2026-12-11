/**
 * UI tools (docs/06-tools.md): they put something on the user's screen (a chart, a table, the
 * brief summary, a question, follow-up chips). Each one emits its chat event and adds a part to
 * the assistant message, so a reload shows the same thing.
 *
 * Chart spec shape follows nao's display_chart (series with dataKey/label/type/yAxis, xKey,
 * valueFormat): Source: getnao/nao apps/shared/src/tools/display-chart.ts @ 8cab258… · Copyright
 * 2025 nao Labs · Apache-2.0 · see /licenses/NAO-APACHE-2.0.txt
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { disruptions, eq, toolArtifacts } from "@sto/db";
import type { ChartSpec } from "@sto/shared";
import { defineTool, toolError, type PlannerTool } from "../tools";

const ARTIFACT_KINDS_FOR_CHART: Record<ChartSpec["kind"], string[]> = {
  stock_timeline: ["stock_timeline"],
  bar: ["plan_comparison", "table"],
  line: ["stock_timeline", "table"],
  kpi: ["plan_comparison", "table"],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const displayChartTool = defineTool("display_chart", {
  description:
    "Show a chart in the chat (and open it in the brief). kind stock_timeline needs a timelineId from get_stock_timeline as sourceId; bar/line/kpi need a chartSourceId from compare_plans or a tableId from display_table, with xKey and series (dataKey, label, type bar|line|area, yAxis left|right). The rows never come back to you; the UI draws them.",
  step: "Drawing a chart",
  async run(input, t) {
    if (!UUID.test(input.sourceId)) throw toolError(`sourceId ${input.sourceId} is not a stored id. Call get_stock_timeline or compare_plans first and pass the id it returns.`);
    const [artifact] = await t.db.select({ id: toolArtifacts.id, kind: toolArtifacts.kind, conversationId: toolArtifacts.conversationId }).from(toolArtifacts).where(eq(toolArtifacts.id, input.sourceId));
    if (!artifact || (artifact.conversationId && artifact.conversationId !== t.conversationId)) {
      throw toolError(`No stored data ${input.sourceId}. Call get_stock_timeline or compare_plans first and pass the id it returns.`);
    }
    if (!ARTIFACT_KINDS_FOR_CHART[input.kind].includes(artifact.kind)) {
      throw toolError(`A ${input.kind} chart cannot use ${artifact.kind} data. Use kind ${artifact.kind === "stock_timeline" ? "stock_timeline" : "bar"}.`);
    }
    const spec: ChartSpec = { kind: input.kind, title: input.title, sourceId: input.sourceId, xKey: input.xKey, series: input.series, valueFormat: input.valueFormat };
    t.emit("chart", { chartId: artifact.id, spec });
    t.addPart({ type: "chart", chartId: artifact.id, spec });
    return { shown: true, chartId: artifact.id };
  },
});

export const displayTableTool = defineTool("display_table", {
  description: "Show a short table in the chat (at most 20 rows). Give columns (key, label, format text|number|rupees|time) and rows copied from tool results. Returns a tableId that display_chart can use.",
  step: "Making a table",
  async run(input, t) {
    let rows = input.rows ?? [];
    if (!rows.length && input.sourceId) {
      const [artifact] = UUID.test(input.sourceId) ? await t.db.select().from(toolArtifacts).where(eq(toolArtifacts.id, input.sourceId)) : [];
      const stored = (artifact?.data as { rows?: Record<string, string | number | boolean | null>[] } | undefined)?.rows;
      if (!stored) throw toolError(`No stored rows for ${input.sourceId}. Pass rows directly.`);
      rows = stored.slice(0, 20);
    }
    if (!rows.length) throw toolError("Pass rows (at most 20) or a sourceId with stored rows.");
    const keys = new Set(input.columns.map(c => c.key));
    const trimmed = rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => keys.has(k))));
    const [stored] = await t.db.insert(toolArtifacts).values({ kind: "table", conversationId: t.conversationId, data: { rows: trimmed, columns: input.columns } }).returning({ id: toolArtifacts.id });
    t.emit("table", { title: input.title, columns: input.columns, rows: trimmed });
    t.addPart({ type: "table", title: input.title, columns: input.columns, rows: trimmed });
    return { shown: true, tableId: stored!.id, rows: trimmed.length };
  },
});

export const updateBriefTool = defineTool("update_brief", {
  description: "Write the one-line summary (≤280 characters) shown at the top of the disruption brief, and switch the brief to a tab. Use after an analysis. Every number must come from tool results.",
  step: "Updating the brief",
  async run(input, t) {
    if (!UUID.test(input.disruptionId)) throw toolError(`No disruption ${input.disruptionId}. Use list_disruptions to find ids.`);
    const [row] = await t.db.update(disruptions).set({ briefSummary: input.summary }).where(eq(disruptions.id, input.disruptionId)).returning({ id: disruptions.id, title: disruptions.title });
    if (!row) throw toolError(`No disruption ${input.disruptionId}. Use list_disruptions to find ids.`);
    const view = input.tab ?? "overview";
    t.emit("brief.update", { disruptionId: row.id, view, title: row.title });
    t.addPart({ type: "brief", disruptionId: row.id, view, title: row.title });
    return { updated: true, disruptionId: row.id, tab: view };
  },
});

export const clarificationTool = defineTool("clarification", {
  description: "Ask the manager a question when information is missing or the choice is theirs. Give 2–5 short options when the answers are known. The turn ends; the next user message is the answer.",
  step: "Asking you",
  async run(input, t) {
    const cardId = randomUUID();
    t.emit("clarification", { cardId, question: input.question, options: input.options });
    t.addPart({ type: "clarification", cardId, question: input.question, options: input.options });
    return { asked: true, cardId };
  },
});

export const suggestFollowUpsTool = defineTool("suggest_follow_ups", {
  description: "Up to 3 short follow-up questions the manager might ask next, shown as chips under your reply. Call at the end of a reply.",
  async run(input, t) {
    t.emit("follow_ups", { suggestions: input.suggestions });
    t.addPart({ type: "follow_ups", suggestions: input.suggestions });
    return { shown: true };
  },
});

export const UI_TOOLS: PlannerTool[] = [displayChartTool, displayTableTool, updateBriefTool, clarificationTool, suggestFollowUpsTool] as PlannerTool[];

/**
 * The chat stream contract: one zod schema per SSE event, and the stored message parts.
 * Ported from Aceraa packages/contracts/src/chat-events.ts. Browser-safe: no Node imports.
 */
import { z } from "zod";

export const chartSeriesSchema = z.object({
  dataKey: z.string(),
  label: z.string(),
  type: z.enum(["bar", "line", "area"]).optional(),
  yAxis: z.enum(["left", "right"]).optional(),
  color: z.string().optional(),
});

export const chartSpecSchema = z.object({
  kind: z.enum(["stock_timeline", "bar", "line", "kpi"]),
  title: z.string(),
  sourceId: z.string(),
  xKey: z.string().optional(),
  series: z.array(chartSeriesSchema).optional(),
  valueFormat: z.enum(["number", "rupees", "units", "hours"]).optional(),
});
export type ChartSpec = z.infer<typeof chartSpecSchema>;

export const tableColumnSchema = z.object({ key: z.string(), label: z.string(), format: z.enum(["text", "number", "rupees", "time"]).optional() });

export const messagePartSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("step"), label: z.string(), tool: z.string().optional(), status: z.enum(["running", "done", "error"]).optional() }),
  z.object({ type: z.literal("tool"), name: z.string() }),
  z.object({ type: z.literal("reasoning"), text: z.string() }),
  z.object({ type: z.literal("chart"), chartId: z.string(), spec: chartSpecSchema }),
  z.object({ type: z.literal("table"), title: z.string(), columns: z.array(tableColumnSchema), rows: z.array(z.record(z.string(), z.unknown())) }),
  z.object({ type: z.literal("recommendation"), recommendationId: z.string(), revision: z.number().int() }),
  z.object({ type: z.literal("clarification"), cardId: z.string(), question: z.string(), options: z.array(z.string()).optional() }),
  z.object({ type: z.literal("clarification_response"), cardId: z.string(), value: z.string() }),
  z.object({ type: z.literal("brief"), disruptionId: z.string(), view: z.string(), title: z.string().optional() }),
  z.object({ type: z.literal("event"), kind: z.string(), text: z.string() }),
  z.object({ type: z.literal("feedback"), value: z.enum(["up", "down"]) }),
  z.object({ type: z.literal("follow_ups"), suggestions: z.array(z.string()) }),
  z.object({ type: z.literal("import_mapping"), importId: z.string(), target: z.string(), mapping: z.record(z.string(), z.string()) }),
]);
export type MessagePart = z.infer<typeof messagePartSchema>;

export const chatEventSchemas = {
  "message.start": z.object({ messageId: z.string(), userMessageId: z.string(), conversationId: z.string() }),
  "text.delta": z.object({ text: z.string() }),
  "reasoning.delta": z.object({ text: z.string() }),
  step: z.object({ label: z.string(), tool: z.string().optional() }),
  "step.end": z.object({ tool: z.string(), ok: z.boolean() }),
  chart: z.object({ chartId: z.string(), spec: chartSpecSchema }),
  table: z.object({ title: z.string(), columns: z.array(tableColumnSchema), rows: z.array(z.record(z.string(), z.unknown())) }),
  recommendation: z.object({ recommendationId: z.string(), revision: z.number().int() }),
  clarification: z.object({ cardId: z.string(), question: z.string(), options: z.array(z.string()).optional() }),
  "brief.update": z.object({ disruptionId: z.string(), view: z.string(), title: z.string().optional() }),
  follow_ups: z.object({ suggestions: z.array(z.string()) }),
  import_mapping: z.object({ importId: z.string(), target: z.string(), mapping: z.record(z.string(), z.string()) }),
  "message.end": z.object({ messageId: z.string(), status: z.enum(["complete", "stopped", "error"]) }),
  error: z.object({ message: z.string(), messageId: z.string().optional() }),
} as const;

export type ChatEventName = keyof typeof chatEventSchemas;
export const CHAT_EVENT_NAMES = Object.keys(chatEventSchemas) as ChatEventName[];
export type ChatEvent = { [K in ChatEventName]: { event: K; data: z.infer<(typeof chatEventSchemas)[K]> } }[ChatEventName];

export function parseChatEvent(event: string, data: unknown): ChatEvent | null {
  const schema = (chatEventSchemas as Record<string, z.ZodType>)[event];
  if (!schema) return null;
  const parsed = schema.safeParse(data);
  return parsed.success ? ({ event, data: parsed.data } as ChatEvent) : null;
}

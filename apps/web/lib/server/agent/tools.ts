/**
 * Planner tool plumbing (ported from Aceraa apps/api/src/modules/chat/tools.ts).
 *
 * Every tool is defined once with `defineTool(name, { description, step, run, toModelOutput? })`.
 * The input schema comes from `plannerToolInputs` in @sto/shared, so the UI and tests reuse it.
 * `runTool` zod-parses the input, emits the step label, runs with a timeout, and returns any
 * failure to the model as an error result: it never throws (except on abort).
 */
import "server-only";
import { z } from "zod";
import type { Db } from "@sto/db";
import { plannerToolInputs, type ChatEventName, type MessagePart, type OpsData, type PlannerToolName } from "@sto/shared";
import type { SessionEmployee } from "@/lib/server/session";

export interface ToolContext {
  db: Db;
  employee: SessionEmployee;
  conversationId: string;
  messageId: string;
  /** The disruption this conversation is about, when there is one. */
  disruptionId?: string | null;
  emit(event: ChatEventName, data: unknown): void;
  addPart(part: MessagePart): void;
  signal: AbortSignal;
  /** Data version at the start of the turn. */
  dataVersion: number;
  /** The operational data, loaded once per turn (tools never write operational rows). */
  data(): Promise<OpsData>;
}

export interface PlannerTool<S extends z.ZodType = z.ZodType> {
  name: PlannerToolName;
  description: string;
  input: S;
  /** Shown to the user while the tool runs ("Checking what breaks first"). May use input fields in {braces}. */
  step?: string | ((input: z.infer<S>) => string);
  /** Default 8 s; compare_plans uses 15 s (docs/05). */
  timeoutMs?: number;
  run(input: z.infer<S>, t: ToolContext): Promise<unknown>;
  /** What the model sees instead of the JSON result. */
  toModelOutput?(result: unknown): string;
}

export const DEFAULT_TOOL_TIMEOUT_MS = 8_000;

export function defineTool<N extends PlannerToolName>(
  name: N,
  def: Omit<PlannerTool<(typeof plannerToolInputs)[N]>, "name" | "input">,
): PlannerTool<(typeof plannerToolInputs)[N]> {
  return { name, input: plannerToolInputs[name], ...def };
}

/** Keywords structured decoding does not enforce; zod still checks them in `runTool`. (Aceraa json-schema.ts) */
const UNSUPPORTED = new Set([
  "$schema", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
  "minLength", "maxLength", "pattern", "format", "maxItems", "uniqueItems", "minProperties", "maxProperties",
]);

/** A zod schema as the JSON Schema sent to the model: closed objects, unsupported keywords dropped. */
export function toModelJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, { target: "draft-7", io: "output", unrepresentable: "any" }) as Record<string, unknown>;
  return clean(raw) as Record<string, unknown>;
}

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (UNSUPPORTED.has(key)) continue;
    if (key === "minItems" && typeof value === "number" && value > 1) continue;
    out[key] = key === "properties" ? Object.fromEntries(Object.entries(value as object).map(([k, v]) => [k, clean(v)])) : clean(value);
  }
  if (out.type === "object" && out.properties && out.additionalProperties === undefined) out.additionalProperties = false;
  return out;
}

export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export function toolSpecs(tools: PlannerTool[]): ToolSpec[] {
  return tools.map(t => ({ name: t.name, description: t.description, inputSchema: toModelJsonSchema(t.input) }));
}

export function stepLabel(tool: PlannerTool, input: unknown): string | null {
  if (!tool.step) return null;
  const raw = typeof tool.step === "function" ? tool.step(input) : tool.step;
  return raw.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = (input as Record<string, unknown> | null)?.[key];
    return typeof value === "string" || typeof value === "number" ? String(value) : "";
  }).replace(/\s+/g, " ").trim();
}

function withTimeout<T>(promise: Promise<T>, ms: number, signal: AbortSignal): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`The tool took longer than ${Math.round(ms / 1000)} s. Try a narrower request.`)), ms);
  });
  const aborted = new Promise<never>((_, reject) => {
    if (signal.aborted) reject(signal.reason ?? new Error("aborted"));
    signal.addEventListener("abort", () => reject(signal.reason ?? new Error("aborted")), { once: true });
  });
  return Promise.race([promise, timeout, aborted]).finally(() => clearTimeout(timer));
}

/** Run one tool call. Bad input and tool failures go back to the model as an error result, never thrown. */
export async function runTool(tools: PlannerTool[], name: string, rawInput: unknown, t: ToolContext): Promise<{ content: string; isError: boolean }> {
  const tool = tools.find(x => x.name === name);
  if (!tool) return { content: JSON.stringify({ error: `Unknown tool ${name}. Use only the tools offered.` }), isError: true };
  const parsed = tool.input.safeParse(rawInput ?? {});
  if (!parsed.success) {
    return { content: JSON.stringify({ error: "invalid input", issues: parsed.error.issues.map(i => `${i.path.join(".") || "input"}: ${i.message}`) }), isError: true };
  }
  const label = stepLabel(tool, parsed.data);
  // The saved part is updated in place when the call ends, so a reloaded message shows the outcome.
  const part: Extract<MessagePart, { type: "step" }> | null = label ? { type: "step", label, tool: name, status: "running" } : null;
  if (part) {
    t.emit("step", { label: part.label, tool: name });
    t.addPart(part);
  }
  try {
    const result = await withTimeout(tool.run(parsed.data, t), tool.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS, t.signal);
    if (part) part.status = "done";
    t.emit("step.end", { tool: name, ok: true });
    return { content: tool.toModelOutput ? tool.toModelOutput(result) : JSON.stringify(result), isError: false };
  } catch (err) {
    if (t.signal.aborted) throw err;
    if (part) part.status = "error";
    t.emit("step.end", { tool: name, ok: false });
    const message = err instanceof Error ? err.message : "The tool failed.";
    return { content: JSON.stringify({ error: message }), isError: true };
  }
}

/** A model-readable error: what is wrong and which tool finds the right id. */
export class ToolError extends Error {}
export const toolError = (message: string) => new ToolError(message);

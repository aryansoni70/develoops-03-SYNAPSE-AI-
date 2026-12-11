/**
 * One turn's ordered events (ported from Aceraa apps/api/src/modules/chat/trace.ts).
 *
 * Sequence comes from insertion order, not timestamps. Details are bounded projections: a trace
 * never holds secrets or a tool's result content (it can carry customer contact details).
 */
import { agentRunEvents, type DbOrTx } from "@sto/db";

export interface TraceEventFields {
  name?: string | null;
  stepIndex?: number | null;
  durationMs?: number | null;
  tokensIn?: number | null;
  tokensOut?: number | null;
  costUsd?: number | null;
  detail?: Record<string, unknown> | null;
}

export interface TraceEvent {
  seq: number;
  kind: string;
  status: string;
  name: string | null;
  stepIndex: number | null;
  atMs: number;
  durationMs: number | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  detail: Record<string, unknown> | null;
}

/** Longest string kept in an event detail; tool inputs and errors are cut to this. */
export const TRACE_TEXT_LIMIT = 300;
/** Upper bound on one event's serialised detail. */
export const TRACE_DETAIL_BYTES = 2048;
/** A runaway loop cannot write an unbounded timeline. */
export const TRACE_MAX_EVENTS = 200;

export class TurnTrace {
  private readonly events: TraceEvent[] = [];
  private dropped = 0;

  constructor(
    private readonly startedAt: number,
    private readonly now: () => number = Date.now,
  ) {}

  add(kind: string, status: string, fields: TraceEventFields = {}): void {
    if (this.events.length >= TRACE_MAX_EVENTS) {
      this.dropped++;
      return;
    }
    this.events.push({
      seq: this.events.length,
      kind,
      status,
      name: fields.name ?? null,
      stepIndex: fields.stepIndex ?? null,
      atMs: Math.max(0, this.now() - this.startedAt),
      durationMs: fields.durationMs ?? null,
      tokensIn: fields.tokensIn ?? null,
      tokensOut: fields.tokensOut ?? null,
      costUsd: fields.costUsd ?? null,
      detail: fields.detail ? boundDetail(fields.detail) : null,
    });
  }

  /** Events in order. The last one records how many were dropped past the cap, if any. */
  list(): TraceEvent[] {
    if (this.dropped === 0) return [...this.events];
    const last = this.events[this.events.length - 1]!;
    return [...this.events.slice(0, -1), { ...last, detail: { ...(last.detail ?? {}), droppedEvents: this.dropped } }];
  }

  /** Writes the trace. A failed write never changes the reply; it is logged as a degraded trace. */
  async persist(db: DbOrTx, runId: string | null): Promise<boolean> {
    if (!runId) return false;
    const rows = this.list();
    if (!rows.length) return true;
    try {
      await db.insert(agentRunEvents).values(rows.map(e => ({ ...e, runId, costUsd: e.costUsd === null ? null : String(e.costUsd) })));
      return true;
    } catch (err) {
      console.warn("observability degraded: trace was not saved", { runId, events: rows.length, err: failureLabel(err) });
      return false;
    }
  }
}

/** Cuts strings, drops nested objects past one level, and caps the serialised size. */
export function boundDetail(detail: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(detail)) {
    if (value === undefined) continue;
    out[key] = boundValue(value, 0);
  }
  const json = JSON.stringify(out);
  if (Buffer.byteLength(json, "utf8") <= TRACE_DETAIL_BYTES) return out;
  let length = TRACE_DETAIL_BYTES - 64;
  let bounded = { truncated: true, preview: json.slice(0, length) };
  while (length > 0 && Buffer.byteLength(JSON.stringify(bounded), "utf8") > TRACE_DETAIL_BYTES) {
    length = Math.floor(length * 0.8);
    bounded = { truncated: true, preview: json.slice(0, length) };
  }
  return bounded;
}

function boundValue(value: unknown, depth: number): unknown {
  if (typeof value === "string") return cut(value);
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return depth > 0 ? `[${value.length} items]` : value.slice(0, 20).map(v => boundValue(v, depth + 1));
  if (typeof value === "object") {
    if (depth > 0) return "[object]";
    const nested: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 20)) nested[k] = boundValue(v, depth + 1);
    return nested;
  }
  return String(value);
}

function cut(text: string): string {
  return text.length > TRACE_TEXT_LIMIT ? `${text.slice(0, TRACE_TEXT_LIMIT - 1)}…` : text;
}

/** The model's tool input as bounded JSON text. */
export function summariseToolInput(input: unknown): string {
  try {
    return cut(JSON.stringify(input ?? null));
  } catch {
    return "[unserialisable input]";
  }
}

/** The `error` field of a tool's error result, never the success payload. */
export function toolErrorMessage(content: string): string {
  try {
    const parsed = JSON.parse(content) as { error?: unknown; issues?: unknown };
    if (typeof parsed.error === "string") return cut(Array.isArray(parsed.issues) ? `${parsed.error}: ${parsed.issues.join("; ")}` : parsed.error);
  } catch {
    // Not JSON: fall through to a generic label rather than storing raw output.
  }
  return "tool returned an error";
}

/** A short, safe failure label for a thrown error (no stack, bounded, no secrets). */
export function failureLabel(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return cut(raw.replace(/(api[_-]?key|authorization|bearer)\S*\s*[:=]?\s*\S+/gi, "$1 [redacted]"));
}

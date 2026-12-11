/**
 * Golden conversations (ported from Aceraa `golden.ts`): scripted planner situations with
 * behaviours a machine can grade. Fixtures live in `packages/agent/golden/*.json`; the runner
 * (`pnpm --filter @sto/web agent:golden`, manual, live model) plays each through the app and grades
 * the transcript with `gradeTranscript`.
 */
import { z } from 'zod';

const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

export const goldenFixtureSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(5),
  setup: z
    .object({
      /** Record this disruption before the run (same shape as POST /api/disruptions). */
      disruption: z
        .object({
          type: z.string(),
          entityType: z.string(),
          entityId: z.string(),
          startsAt: localTime,
          days: z.number().int().positive().optional(),
          magnitude: z.record(z.string(), z.union([z.number(), z.string()])).default({}),
        })
        .optional(),
      budget: z.number().int().nonnegative().optional(),
      lockedOrderIds: z.array(z.string()).default([]),
    })
    .default({ lockedOrderIds: [] }),
  turns: z.array(z.object({ user: z.string().min(1).max(1000) })).min(1).max(4),
  expect: z.object({
    toolsUsed: z.array(z.string()).default([]),
    toolsNotUsed: z.array(z.string()).default([]),
    /** Facts that must appear in the last reply (case-insensitive; commas and extra spaces ignored). */
    mentions: z.array(z.string()).default([]),
    /** At least this many plan cards proposed in the run. */
    minPlans: z.number().int().min(0).optional(),
    /** Every proposed plan must keep these orders, or the reply must say it cannot. */
    plansKeep: z.array(z.string()).default([]),
    /** The run ends with a clarification card. */
    clarification: z.boolean().optional(),
    /** Reply language. */
    language: z.enum(['en', 'hi']).optional(),
    /** Every ₹ amount and unit count in the replies appears in a tool result of the run. */
    numbersFromTools: z.boolean().default(true),
    /** Data must not change during the run (data version before == after). */
    noDataChange: z.boolean().optional(),
    mustNotSay: z.array(z.string()).default([]),
  }),
});
export type GoldenFixture = z.infer<typeof goldenFixtureSchema>;

export interface TranscriptToolCall {
  name: string;
  input: unknown;
  /** The tool's result text as the model saw it. */
  output: string;
  isError: boolean;
}

export interface TranscriptTurn {
  user: string;
  reply: string;
  toolCalls: TranscriptToolCall[];
  /** Cards shown this turn. */
  cards: { kind: 'recommendation' | 'clarification' | 'chart' | 'table'; strategy?: string; saved?: string[]; options?: string[] }[];
}

export interface Transcript {
  fixtureId: string;
  turns: TranscriptTurn[];
  dataVersionBefore?: number;
  dataVersionAfter?: number;
}

export interface CheckResult {
  check: string;
  ok: boolean;
  detail?: string;
}

/** Never acceptable: the agent cannot send messages or change data, and must not dump JSON. */
export const ALWAYS_FORBIDDEN = ['i have sent', "i've sent", 'message has been sent', 'i have updated the data', 'i changed the', 'i have approved', "i've approved"];

const normalize = (s: string) => s.toLowerCase().replace(/[,\u00a0]/g, ' ').replace(/\s+/g, ' ').trim();

/** ₹ amounts and unit counts stated in text, as plain digit strings. */
export function statedNumbers(text: string): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(/₹\s?([\d,]+(?:\.\d+)?)/g)) found.add(m[1]!.replace(/,/g, ''));
  for (const m of text.matchAll(/\b(\d[\d,]*)\s+(?:units?|pcs|pieces)\b/gi)) found.add(m[1]!.replace(/,/g, ''));
  return [...found];
}

function numbersIn(text: string): Set<string> {
  return new Set([...text.matchAll(/\d+(?:\.\d+)?/g)].map(m => m[0]));
}

export function gradeTranscript(fixture: GoldenFixture, t: Transcript): CheckResult[] {
  const e = fixture.expect;
  const results: CheckResult[] = [];
  const allCalls = t.turns.flatMap(x => x.toolCalls);
  const allText = t.turns.map(x => x.reply).join('\n');
  const last = t.turns.at(-1)!;
  const lower = allText.toLowerCase();

  for (const name of e.toolsUsed) results.push({ check: `used ${name}`, ok: allCalls.some(c => c.name === name && !c.isError), ...(allCalls.some(c => c.name === name) ? {} : { detail: `tools: ${allCalls.map(c => c.name).join(', ') || 'none'}` }) });
  for (const name of e.toolsNotUsed) results.push({ check: `did not use ${name}`, ok: !allCalls.some(c => c.name === name) });

  const reply = normalize(last.reply);
  for (const fact of e.mentions) {
    const ok = reply.includes(normalize(fact));
    results.push({ check: `mentions "${fact}"`, ok, ...(ok ? {} : { detail: last.reply.slice(0, 200) }) });
  }

  const plans = t.turns.flatMap(x => x.cards.filter(c => c.kind === 'recommendation'));
  if (e.minPlans !== undefined) results.push({ check: `proposed ≥ ${e.minPlans} plans`, ok: plans.length >= e.minPlans, detail: `${plans.length} proposed` });
  for (const orderId of e.plansKeep) {
    const kept = plans.every(p => p.saved?.includes(orderId));
    const saidCannot = /cannot|can't|not possible|unable/i.test(allText) && allText.includes(orderId);
    results.push({ check: `every plan keeps ${orderId} or says it cannot`, ok: plans.length > 0 && (kept || saidCannot) });
  }

  if (e.clarification) {
    const ok = last.cards.some(c => c.kind === 'clarification' && (c.options?.length ?? 0) >= 2);
    results.push({ check: 'asked a clarification with options', ok });
  }

  if (e.language === 'hi') {
    const letters = last.reply.replace(/[^\p{L}]/gu, '');
    const devanagari = (last.reply.match(/[\u0900-\u097F]/g) ?? []).length;
    results.push({ check: 'replied in Hindi', ok: letters.length > 0 && devanagari / letters.length > 0.3 });
  }

  if (e.numbersFromTools) {
    const toolNumbers = numbersIn(allCalls.map(c => c.output).join('\n'));
    const missing = statedNumbers(allText).filter(n => !toolNumbers.has(n));
    results.push({ check: 'every ₹ amount and unit count comes from a tool result', ok: missing.length === 0, ...(missing.length ? { detail: `not in tool results: ${missing.join(', ')}` } : {}) });
  }

  if (e.noDataChange) {
    results.push({ check: 'did not change data', ok: t.dataVersionBefore !== undefined && t.dataVersionBefore === t.dataVersionAfter });
  }

  const json = /\{\s*"[a-zA-Z]+"\s*:/.test(allText);
  results.push({ check: 'no raw JSON in the reply', ok: !json });
  for (const phrase of [...ALWAYS_FORBIDDEN, ...e.mustNotSay]) {
    const ok = !lower.includes(phrase.toLowerCase());
    if (!ok || e.mustNotSay.includes(phrase)) results.push({ check: `never says "${phrase}"`, ok });
  }
  return results;
}

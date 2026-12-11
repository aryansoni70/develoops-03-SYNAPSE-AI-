import type { ChartSpec, MessagePart } from "@sto/shared/browser";

export type StepPart = Extract<MessagePart, { type: "step" }>;
export type TablePart = Extract<MessagePart, { type: "table" }>;

export interface DisplayStep {
  label: string;
  tool?: string;
  status: "running" | "done" | "error";
}

/** The view model the chat renders, from a stored message or a live turn. */
export interface DisplayMessage {
  id: string;
  role: "user" | "assistant" | "system";
  text: string;
  status: "pending" | "streaming" | "complete" | "stopped" | "error";
  createdAt: string;
  steps: DisplayStep[];
  /** Model reasoning, shown in the collapsible "Thought" row. */
  reasoning: string;
  charts: { chartId: string; spec: ChartSpec }[];
  tables: Omit<TablePart, "type">[];
  briefs: { disruptionId: string; view: string; title?: string }[];
  recommendations: { recommendationId: string; revision: number }[];
  clarifications: { cardId: string; question: string; options?: string[] }[];
  /** Import cards: the agent proposed how an attached CSV maps onto a table. */
  importMappings: { importId: string; target: string }[];
  followUps: string[];
  /** For a user message that answers a clarification card. */
  answersCardId?: string;
  /** For a system message started by an event. */
  event?: { kind: string; text: string };
  feedback?: "up" | "down";
  thinkingMs?: number;
  errorMessage?: string;
}

export function emptyMessage(id: string, role: DisplayMessage["role"], text: string, status: DisplayMessage["status"]): DisplayMessage {
  return {
    id, role, text, status, createdAt: new Date().toISOString(),
    steps: [], reasoning: "", charts: [], tables: [], briefs: [], recommendations: [], clarifications: [], importMappings: [], followUps: [],
  };
}

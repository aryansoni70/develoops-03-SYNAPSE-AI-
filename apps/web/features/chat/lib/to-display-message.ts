import type { ChatMessage } from "../api/chat.api";
import { emptyMessage, type DisplayMessage } from "../types";

/** Turn a stored message (content + typed parts) into the view model the chat renders. (Aceraa pattern) */
export function toDisplayMessage(message: ChatMessage): DisplayMessage {
  const display: DisplayMessage = { ...emptyMessage(message.id, message.role, message.content, message.status), createdAt: message.createdAt };
  for (const part of message.parts) {
    switch (part.type) {
      case "step":
        if (part.label) display.steps.push({ label: part.label, tool: part.tool, status: part.status ?? "done" });
        break;
      case "reasoning":
        display.reasoning += (display.reasoning ? "\n\n" : "") + part.text;
        break;
      case "chart":
        display.charts.push({ chartId: part.chartId, spec: part.spec });
        break;
      case "table":
        display.tables.push({ title: part.title, columns: part.columns, rows: part.rows });
        break;
      case "brief":
        display.briefs.push({ disruptionId: part.disruptionId, view: part.view, title: part.title });
        break;
      case "recommendation":
        display.recommendations.push({ recommendationId: part.recommendationId, revision: part.revision });
        break;
      case "clarification":
        display.clarifications.push({ cardId: part.cardId, question: part.question, options: part.options });
        break;
      case "import_mapping":
        display.importMappings.push({ importId: part.importId, target: part.target });
        break;
      case "clarification_response":
        display.answersCardId = part.cardId;
        break;
      case "follow_ups":
        display.followUps = part.suggestions;
        break;
      case "event":
        display.event = { kind: part.kind, text: part.text };
        break;
      case "feedback":
        display.feedback = part.value;
        break;
      default:
        break;
    }
  }
  // A stored "running" step belongs to a reply that is no longer being written.
  if (message.status !== "streaming") display.steps = display.steps.map(s => (s.status === "running" ? { ...s, status: message.status === "complete" ? "done" : "error" } : s));
  return display;
}

/** The short label of a step group, like nao's "Explored 1 search, 3 files". */
export function stepsSummary(steps: DisplayMessage["steps"]): string {
  if (!steps.length) return "";
  const failed = steps.filter(s => s.status === "error").length;
  return `Worked through ${steps.length} ${steps.length === 1 ? "step" : "steps"}${failed ? ` · ${failed} failed` : ""}`;
}

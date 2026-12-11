/** Folds older chat turns into a short summary (fast model, low effort). */
export const summaryPrompt = {
  version: 'summary.v1',
  system: `Summarise the earlier part of a conversation between an operations manager and a disruption-planning assistant, so the assistant can continue without the full history.
Keep: decisions made, plans proposed and their status, constraints the manager stated (budgets, locked orders, customers to protect), open questions. Keep order ids, customer names, ₹ amounts and times exactly.
Drop: greetings, repeated explanations, tool details.
Write at most 12 short bullet points, plain text, in English.`,
} as const;

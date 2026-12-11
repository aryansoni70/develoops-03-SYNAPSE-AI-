import { describe, expect, it } from "vitest";
import { stepsSummary, toDisplayMessage } from "./to-display-message";

const base = { id: "m1", role: "assistant" as const, content: "PU-216 breaks first.", model: null, createdAt: "2027-03-25T09:00:00.000Z" };

describe("toDisplayMessage", () => {
  it("maps every part to the view model", () => {
    const m = toDisplayMessage({
      ...base,
      status: "complete",
      parts: [
        { type: "reasoning", text: "Check risk." },
        { type: "step", label: "Checking what breaks first", tool: "get_risk_overview", status: "done" },
        { type: "tool", name: "get_risk_overview" },
        { type: "chart", chartId: "c1", spec: { kind: "stock_timeline", title: "Stock", sourceId: "c1" } },
        { type: "table", title: "At risk", columns: [{ key: "id", label: "Order" }], rows: [{ id: "PU-216" }] },
        { type: "brief", disruptionId: "d1", view: "plans" },
        { type: "clarification", cardId: "k1", question: "Which budget?", options: ["a", "b"] },
        { type: "follow_ups", suggestions: ["What if?"] },
        { type: "feedback", value: "up" },
      ],
    });
    expect(m.reasoning).toBe("Check risk.");
    expect(m.steps).toEqual([{ label: "Checking what breaks first", tool: "get_risk_overview", status: "done" }]);
    expect(m.charts).toHaveLength(1);
    expect(m.tables[0]!.rows).toEqual([{ id: "PU-216" }]);
    expect(m.briefs[0]!.view).toBe("plans");
    expect(m.clarifications[0]!.cardId).toBe("k1");
    expect(m.followUps).toEqual(["What if?"]);
    expect(m.feedback).toBe("up");
  });

  it("closes running steps of a finished reply and reads answers and events", () => {
    const stopped = toDisplayMessage({ ...base, status: "stopped", parts: [{ type: "step", label: "Comparing plans", tool: "compare_plans", status: "running" }] });
    expect(stopped.steps[0]!.status).toBe("error");
    const answer = toDisplayMessage({ ...base, role: "user", status: "complete", content: "₹500", parts: [{ type: "clarification_response", cardId: "k1", value: "₹500" }] });
    expect(answer.answersCardId).toBe("k1");
    const event = toDisplayMessage({ ...base, role: "system", status: "complete", content: "[event] x", parts: [{ type: "event", kind: "replay", text: "Re-run" }] });
    expect(event.event).toEqual({ kind: "replay", text: "Re-run" });
    expect(stepsSummary([{ label: "a", status: "done" }, { label: "b", status: "error" }])).toBe("Worked through 2 steps · 1 failed");
  });
});

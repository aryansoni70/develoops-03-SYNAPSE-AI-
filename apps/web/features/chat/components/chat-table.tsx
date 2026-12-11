"use client";

import { rupees, timeLabel } from "@sto/shared/browser";
import type { TablePart } from "../types";

function cell(value: unknown, format: "text" | "number" | "rupees" | "time" | undefined): string {
  if (value === null || value === undefined) return "—";
  if (format === "rupees" && typeof value === "number") return rupees(value);
  if (format === "number" && typeof value === "number") return value.toLocaleString("en-IN");
  if (format === "time" && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return timeLabel(value);
  return String(value);
}

/** A `table` part: a short table the agent made from tool results (≤ 20 rows). */
export function ChatTable({ table }: { table: Omit<TablePart, "type"> }) {
  return (
    <figure className="min-w-0 rounded-xl border border-border" data-testid="chat-table">
      <figcaption className="border-b border-border px-3 py-2 text-sm font-medium">{table.title}</figcaption>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              {table.columns.map(c => (
                <th key={c.key} scope="col" className={`px-3 py-2 font-medium ${c.format === "number" || c.format === "rupees" ? "text-right" : ""}`}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, i) => (
              <tr key={i} className="border-t border-border">
                {table.columns.map(c => (
                  <td key={c.key} className={`px-3 py-2 ${c.format === "number" || c.format === "rupees" ? "text-right tabular-nums" : ""}`}>{cell(row[c.key], c.format)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

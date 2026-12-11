"use client";

import { rupees, timeLabel } from "@sto/shared/browser";
import type { Board } from "../api/board.api";
import { EditableCell } from "./editable-cell";
import { usePatchSettings } from "@/features/settings/api/settings.api";
import { useEmployee } from "@/features/session/session-context";
import { cn } from "@/lib/utils/cn";

function Tile({ label, value, sub, tone, compact }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "danger" | "ok"; compact?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-border bg-panel px-4 py-3">
      <div className="truncate text-[12px] text-muted-foreground">{label}</div>
      <div className={cn("mt-1 font-semibold tabular-nums", compact ? "text-[17px] leading-[22px]" : "truncate text-[22px] leading-7", tone === "danger" && "text-destructive", tone === "ok" && "text-success")}>{value}</div>
      {sub ? <div className="mt-0.5 truncate text-[12px] text-muted-foreground">{sub}</div> : null}
    </div>
  );
}

/** Big number + label, like nao's "Revenue YTD" tiles. Budget is editable here (F3). */
export function KpiTiles({ board }: { board: Board }) {
  const { kpis } = board;
  const employee = useEmployee();
  const patch = usePatchSettings();
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5" data-testid="kpi-tiles">
      <Tile label="Orders at risk" value={kpis.ordersAtRisk} sub={`of ${kpis.ordersTotal} open`} tone={kpis.ordersAtRisk ? "danger" : "ok"} />
      <Tile label="Units short" value={kpis.unitsShort} tone={kpis.unitsShort ? "danger" : undefined} />
      <Tile label="First breach" compact={Boolean(kpis.firstBreach)} value={kpis.firstBreach ? timeLabel(kpis.firstBreach.due) : "None"} sub={kpis.firstBreach ? `${kpis.firstBreach.orderId} · short ${kpis.firstBreach.short}` : undefined} />
      <Tile label="Value at risk" value={rupees(kpis.valueAtRisk)} />
      <Tile
        label="Budget left"
        value={rupees(kpis.budgetLeft)}
        sub={
          <span className="inline-flex items-center gap-1">
            of
            <EditableCell
              label="Disruption budget"
              type="number"
              min={0}
              value={kpis.budget}
              display={rupees(kpis.budget)}
              disabled={employee.role !== "manager"}
              className="-my-1 h-6 px-1 text-[12px]"
              onSave={next => patch.mutateAsync({ patch: { disruptionBudget: Number(next) }, label: `Budget set to ${rupees(Number(next))}` })}
            />
          </span>
        }
      />
    </div>
  );
}

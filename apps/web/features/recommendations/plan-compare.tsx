"use client";

import { rupees, timeLabel, type Plan, type PlanComparison } from "@sto/shared/browser";
import { ScaleIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils/cn";

const ACTION_VERB: Record<string, string> = {
  transfer: "Move",
  buy: "Buy",
  expedite: "Expedite",
  reroute: "Reroute",
  reallocate: "Reallocate",
};

function sameAsLabel(plan: Plan, comparison: PlanComparison): string | null {
  const group = comparison.sameAs.find(g => g.includes(plan.strategy));
  if (!group || group[0] === plan.strategy) return null;
  return comparison.plans.find(p => p.strategy === group[0])?.label ?? null;
}

/** Plans tab: one column per strategy, a trade-off strip above. Computed in code, no model call. */
export function PlanCompare({ comparison, names, highlight }: { comparison: PlanComparison; names: { orders: Map<string, string>; locations: Map<string, string> }; highlight?: string }) {
  return (
    <div className="space-y-4" data-testid="plan-compare">
      {comparison.tradeoff ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-panel px-4 py-3 text-[14px]" data-testid="tradeoff">
          <ScaleIcon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p><span className="font-medium">Trade-off: </span>{comparison.tradeoff.text}</p>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-panel px-4 py-3 text-[14px] text-muted-foreground">All strategies agree on these numbers.</div>
      )}
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
        {comparison.plans.map(plan => {
          const same = sameAsLabel(plan, comparison);
          return (
            <section key={plan.strategy} data-strategy={plan.strategy}
              className={cn("flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-background p-3.5", highlight === plan.strategy && "border-primary ring-1 ring-primary/30")}>
              <header>
                <h3 className="text-[14px] font-medium">{plan.label}</h3>
                <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{plan.rule}</p>
              </header>
              {same ? <Badge variant="neutral" className="self-start">Same as {same}</Badge> : null}
              <dl className="grid grid-cols-3 gap-1 text-center">
                <div className="rounded-lg bg-panel py-1.5"><dt className="text-[11px] text-muted-foreground">Saved</dt><dd className="text-[16px] font-semibold tabular-nums text-success">{plan.saved.length}</dd></div>
                <div className="rounded-lg bg-panel py-1.5"><dt className="text-[11px] text-muted-foreground">Lost</dt><dd className={cn("text-[16px] font-semibold tabular-nums", plan.lost.length && "text-destructive")}>{plan.lost.length}</dd></div>
                <div className="rounded-lg bg-panel py-1.5"><dt className="text-[11px] text-muted-foreground">Cost</dt><dd className="text-[16px] font-semibold tabular-nums">{rupees(plan.cost)}</dd></div>
              </dl>
              <div className="text-[12px]">
                <div className="mb-1 font-medium text-muted-foreground">Actions</div>
                {plan.actions.length ? (
                  <ul className="space-y-1">
                    {plan.actions.map(a => (
                      <li key={a.id} className="leading-snug">
                        {ACTION_VERB[a.type] ?? a.type} {a.units} → {names.locations.get(a.toLocationId) ?? a.toLocationId} by {timeLabel(a.eta)}, {rupees(a.cost)}
                        <span className="text-muted-foreground"> · {a.forOrderIds.join(", ")}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-muted-foreground">No actions</p>}
              </div>
              <div className="text-[12px]">
                <div className="mb-1 font-medium text-muted-foreground">Orders</div>
                <ul className="space-y-0.5">
                  {plan.impact.map(i => (
                    <li key={i.orderId} className="flex items-center justify-between gap-2">
                      <span className="truncate">{i.orderId} {names.orders.get(i.orderId) ?? ""}</span>
                      <span className={cn("shrink-0", i.after === "covered" ? "text-success" : "text-destructive")}>
                        {i.after === "covered" ? (i.before === "covered" ? "covered" : "saved") : i.after === "late" && i.lateByHours !== null ? `late ${Math.round(i.lateByHours)} h` : "lost"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              {plan.lockedLost.length ? <p className="text-[12px] text-destructive">Breaks locked: {plan.lockedLost.join(", ")}</p> : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

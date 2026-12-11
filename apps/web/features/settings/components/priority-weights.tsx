"use client";

import { useQuery } from "@tanstack/react-query";
import { rupees, STRATEGY_IDS, type PriorityWeights, type Strategy } from "@sto/shared/browser";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useEmployee } from "@/features/session/session-context";
import { apiFetch } from "@/lib/api/api-error";
import { cn } from "@/lib/utils/cn";
import { settingsQueries, usePatchSettings } from "../api/settings.api";

const WEIGHTS: { key: keyof PriorityWeights; label: string; description: string; max: number; step: number }[] = [
  { key: "tier", label: "Customer tier", description: "Strategic over key over standard", max: 10, step: 0.5 },
  { key: "tenure", label: "Tenure", description: "Years as a customer", max: 10, step: 0.5 },
  { key: "margin", label: "Margin", description: "Customer margin %", max: 10, step: 0.5 },
  { key: "value", label: "Order value", description: "Units × price, relative to the largest open order", max: 10, step: 0.5 },
  { key: "penalty", label: "Late penalty", description: "Penalty per day late", max: 10, step: 0.5 },
  { key: "locked", label: "Locked orders", description: "Bonus that keeps locked orders on top", max: 1000, step: 10 },
];

const STRATEGY_LABEL: Record<Strategy, string> = {
  "customer-priority": "Customer priority",
  "most-orders": "Most orders",
  "earliest-deadline": "Earliest deadline",
  "most-units": "Most units",
  "lowest-cost": "Lowest cost",
};

interface PreviewRow { orderId: string; customerName: string; tier: string; current: number; proposed: number; currentRank: number; proposedRank: number }

function Row({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div className="min-w-0">
        <div className="text-[14px] font-medium">{title}</div>
        <div className="text-[12px] text-muted-foreground">{description}</div>
      </div>
      <div className="flex items-center gap-3">{children}</div>
    </div>
  );
}

/** `/settings`: priority weights with a live preview of how order ranks change, budget, default strategy. */
export function SettingsView() {
  const query = useQuery(settingsQueries.get());
  const patch = usePatchSettings();
  const canEdit = useEmployee().role === "manager";
  const [weights, setWeights] = useState<PriorityWeights | null>(null);
  const [budget, setBudget] = useState("");
  const [preview, setPreview] = useState<PreviewRow[] | null>(null);

  useEffect(() => {
    if (query.data) {
      setWeights(query.data.priorityWeights);
      setBudget(String(query.data.disruptionBudget));
    }
  }, [query.data]);

  useEffect(() => {
    if (!weights) return;
    const t = setTimeout(() => {
      apiFetch<PreviewRow[]>("/api/settings/preview", { method: "POST", json: { priorityWeights: weights } }).then(setPreview).catch(() => setPreview(null));
    }, 200);
    return () => clearTimeout(t);
  }, [weights]);

  if (query.isPending || !weights) return <div className="space-y-3"><Skeleton className="h-40" /><Skeleton className="h-64" /></div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const settings = query.data;
  const dirty = JSON.stringify(weights) !== JSON.stringify(settings.priorityWeights);

  return (
    <div className="space-y-6">
      <Card className="divide-y divide-border p-0">
        <Row title="Disruption budget" description="Money the plans may spend on transfers and backup buys">
          <Input aria-label="Disruption budget" type="number" min={0} className="h-8 w-28 text-right" value={budget} disabled={!canEdit} onChange={e => setBudget(e.target.value)} />
          <Button size="sm" disabled={!canEdit || budget === String(settings.disruptionBudget) || budget === ""} loading={patch.isPending}
            onClick={() => patch.mutate({ patch: { disruptionBudget: Number(budget) }, label: `Budget set to ${rupees(Number(budget))}` })}>Save</Button>
        </Row>
        <Row title="Default strategy" description="Which plan the agent leads with">
          <Select aria-label="Default strategy" className="w-48" size="sm" disabled={!canEdit} value={settings.defaultStrategy}
            options={STRATEGY_IDS.map(s => ({ value: s, label: STRATEGY_LABEL[s] }))}
            onValueChange={v => patch.mutate({ patch: { defaultStrategy: v as Strategy }, label: `Default strategy: ${STRATEGY_LABEL[v as Strategy]}` })} />
        </Row>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <Card className="divide-y divide-border p-0">
          <div className="px-5 py-4">
            <h2 className="text-[15px] font-semibold">Priority weights</h2>
            <p className="text-[12px] text-muted-foreground">How the customer-priority strategy ranks orders.</p>
          </div>
          {WEIGHTS.map(w => (
            <div key={w.key} className="px-5 py-3">
              <div className="flex items-center justify-between text-[13px]">
                <label htmlFor={`w-${w.key}`} className="font-medium">{w.label}</label>
                <span className="tabular-nums text-muted-foreground">{weights[w.key]}</span>
              </div>
              <input id={`w-${w.key}`} type="range" min={0} max={w.max} step={w.step} value={weights[w.key]} disabled={!canEdit}
                onChange={e => setWeights({ ...weights, [w.key]: Number(e.target.value) })}
                className="mt-1.5 w-full accent-[var(--primary)]" />
              <p className="text-[12px] text-muted-foreground">{w.description}</p>
            </div>
          ))}
          <div className="flex justify-end gap-2 px-5 py-3">
            <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => setWeights(settings.priorityWeights)}>Undo</Button>
            <Button size="sm" disabled={!dirty || !canEdit} loading={patch.isPending} onClick={() => patch.mutate({ patch: { priorityWeights: weights }, label: "Priority weights saved" })}>Save weights</Button>
          </div>
        </Card>

        <Card className="p-0">
          <div className="px-5 py-4">
            <h2 className="text-[15px] font-semibold">Preview</h2>
            <p className="text-[12px] text-muted-foreground">Open orders ranked with these weights.</p>
          </div>
          {preview ? (
            <table className="w-full text-[13px]" data-testid="weights-preview">
              <thead className="border-y border-border bg-panel">
                <tr>{["#", "Order", "Customer", "Score"].map(h => <th key={h} className="px-4 py-2 text-left text-[12px] font-medium text-muted-foreground">{h}</th>)}</tr>
              </thead>
              <tbody>
                {preview.map(r => {
                  const moved = r.currentRank - r.proposedRank;
                  return (
                    <tr key={r.orderId} className="border-b border-border/60 last:border-0">
                      <td className="px-4 py-2 tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          {r.proposedRank}
                          {moved > 0 ? <ArrowUpIcon className="size-3 text-success" aria-label={`up ${moved}`} /> : moved < 0 ? <ArrowDownIcon className="size-3 text-destructive" aria-label={`down ${-moved}`} /> : null}
                        </span>
                      </td>
                      <td className="px-4 py-2 font-medium">{r.orderId}</td>
                      <td className="px-4 py-2">{r.customerName} <span className="text-muted-foreground">· {r.tier}</span></td>
                      <td className={cn("px-4 py-2 tabular-nums", r.proposed !== r.current && "text-primary")}>
                        {r.proposed.toFixed(2)}{r.proposed !== r.current ? <span className="text-muted-foreground"> (was {r.current.toFixed(2)})</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : <div className="px-5 pb-5"><Skeleton className="h-40" /></div>}
        </Card>
      </div>
    </div>
  );
}

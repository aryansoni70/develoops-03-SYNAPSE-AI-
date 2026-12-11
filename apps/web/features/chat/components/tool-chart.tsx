"use client";

/*
 * Renders a `chart` part from its spec. Behaviour after nao's display-chart.tsx (series toggles,
 * value formats, mixed bar + line with a right axis), simplified.
 * Source: getnao/nao apps/frontend/src/components/tool-calls/display-chart.tsx @ 8cab258… ·
 * Copyright 2025 nao Labs · Apache-2.0 · see /licenses/NAO-APACHE-2.0.txt
 */
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRightIcon } from "lucide-react";
import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { rupees, type ChartSpec, type TimelinePoint } from "@sto/shared/browser";
import { Skeleton } from "@/components/ui/skeleton";
import { StockTimelineChart } from "@/features/brief/components/stock-timeline-chart";
import { cn } from "@/lib/utils/cn";
import { chatQueries } from "../api/chat.api";

const AXIS = { fontSize: 11, fill: "var(--muted-foreground)" } as const;
const SERIES_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)", "var(--chart-6)"];

export interface StoredTimeline {
  locationId: string;
  locationName: string;
  productId: string;
  productName: string;
  points: TimelinePoint[];
}

function formatValue(value: unknown, format: ChartSpec["valueFormat"]): string {
  if (typeof value !== "number") return String(value ?? "");
  if (format === "rupees") return rupees(value);
  if (format === "units") return `${value} units`;
  if (format === "hours") return `${value} h`;
  return value.toLocaleString("en-IN");
}

export function ToolChart({ chartId, spec, onOpen }: { chartId: string; spec: ChartSpec; onOpen?: (timeline: StoredTimeline | null) => void }) {
  const artifact = useQuery(chatQueries.artifact(chartId));
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  if (artifact.isPending) return <Skeleton className="h-[260px] w-full rounded-xl" aria-label="Loading chart" />;
  if (artifact.isError || !artifact.data) {
    return (
      <div className="grid h-32 place-items-center rounded-xl border border-border text-sm text-muted-foreground">Chart data unavailable.</div>
    );
  }

  const header = (subtitle?: string, timeline: StoredTimeline | null = null) => (
    <div className="mb-2 flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{spec.title}</div>
        {subtitle ? <div className="truncate text-xs text-muted-foreground">{subtitle}</div> : null}
      </div>
      {onOpen ? (
        <button type="button" onClick={() => onOpen(timeline)} className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" aria-label="Open in the brief">
          Open in brief <ArrowUpRightIcon className="size-3.5" />
        </button>
      ) : null}
    </div>
  );

  if (artifact.data.kind === "stock_timeline") {
    const data = artifact.data.data as StoredTimeline;
    return (
      <div className="rounded-xl border border-border p-3" data-testid="chat-chart" data-chart-kind="stock_timeline">
        {header(`${data.productName} · ${data.locationName}`, data)}
        <StockTimelineChart title="" points={data.points} height={220} />
      </div>
    );
  }

  const stored = artifact.data.data as { rows?: Record<string, unknown>[]; xKey?: string };
  const rows = stored.rows ?? [];
  const xKey = spec.xKey ?? stored.xKey ?? Object.keys(rows[0] ?? {})[0] ?? "x";
  const series: NonNullable<ChartSpec["series"]> = spec.series?.length
    ? spec.series
    : Object.keys(rows[0] ?? {}).filter(k => k !== xKey && typeof rows[0]?.[k] === "number").map(k => ({ dataKey: k, label: k }));
  const hasRight = series.some(s => s.yAxis === "right");

  return (
    <div className="rounded-xl border border-border p-3" data-testid="chat-chart" data-chart-kind={spec.kind}>
      {header()}
      <div className="h-[220px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 8, right: 4, bottom: 8, left: -12 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey={xKey} tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--border)" }} />
            <YAxis yAxisId="left" tick={AXIS} tickLine={false} axisLine={false} tickFormatter={v => formatValue(v, spec.valueFormat)} />
            {hasRight ? <YAxis yAxisId="right" orientation="right" tick={AXIS} tickLine={false} axisLine={false} /> : null}
            <Tooltip formatter={(v: unknown) => formatValue(v, spec.valueFormat)} contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }} />
            {series.map((s, i) =>
              hidden.has(s.dataKey) ? null : (s.type ?? (spec.kind === "line" ? "line" : "bar")) === "line" ? (
                <Line key={s.dataKey} yAxisId={s.yAxis ?? "left"} dataKey={s.dataKey} name={s.label} stroke={SERIES_COLORS[i % SERIES_COLORS.length]} strokeWidth={2} dot={false} isAnimationActive={false} />
              ) : (
                <Bar key={s.dataKey} yAxisId={s.yAxis ?? "left"} dataKey={s.dataKey} name={s.label} fill={SERIES_COLORS[i % SERIES_COLORS.length]} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              ),
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {series.length > 1 ? (
        <div className="mt-2 flex flex-wrap gap-3">
          {series.map((s, i) => (
            <button
              key={s.dataKey}
              type="button"
              aria-pressed={!hidden.has(s.dataKey)}
              onClick={() => setHidden(prev => {
                const next = new Set(prev);
                if (next.has(s.dataKey)) next.delete(s.dataKey);
                else next.add(s.dataKey);
                return next;
              })}
              className={cn("inline-flex items-center gap-1.5 text-xs text-muted-foreground", hidden.has(s.dataKey) && "opacity-40")}
            >
              <span className="size-2 rounded-full" style={{ background: SERIES_COLORS[i % SERIES_COLORS.length] }} aria-hidden />
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

"use client";

import type { TimelinePoint } from "@sto/shared/browser";
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const AXIS = { fontSize: 11, fill: "var(--muted-foreground)" } as const;

function TimelineTooltip({ active, payload }: { active?: boolean; payload?: { payload: TimelinePoint }[] }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2 text-[12px] shadow-[var(--shadow-popover)]">
      <div className="font-medium">{p.label}</div>
      <div className="text-muted-foreground">On hand {p.onHand} · promised so far {p.demandCumulative}</div>
      {p.arrivals ? <div className="text-muted-foreground">Arrives {p.arrivals}</div> : null}
      {p.dueOrders.length ? <div className="text-muted-foreground">Due {p.dueOrders.join(", ")}</div> : null}
      {p.short ? <div className="text-destructive">Short {p.short} ({p.shortOrders.join(", ")})</div> : null}
    </div>
  );
}

/**
 * Stock vs promised at one location: bars = stock on hand after each event, line = cumulative
 * promised units (right axis), dashed marker at each due time, red bars where an order is short.
 */
export function StockTimelineChart({ title, points, height = 220 }: { title: string; points: TimelinePoint[]; height?: number }) {
  const max = Math.max(1, ...points.map(p => Math.max(p.onHand, p.demandCumulative)));
  return (
    <figure className="min-w-0" aria-label={title || "Stock vs promised"}>
      {title ? <figcaption className="mb-2 text-sm font-medium">{title}</figcaption> : null}
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 8, right: 4, bottom: 8, left: -18 }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={{ stroke: "var(--border)" }} angle={-30} textAnchor="end" height={48} interval={0} />
            <YAxis yAxisId="stock" tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} domain={[0, max]} />
            <YAxis yAxisId="demand" orientation="right" tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} domain={[0, max]} width={28} />
            <Tooltip content={<TimelineTooltip />} cursor={{ fill: "var(--muted)", opacity: 0.6 }} />
            {points.filter(p => p.dueOrders.length).map(p => (
              <ReferenceLine
                key={p.t}
                yAxisId="stock"
                x={p.label}
                stroke={p.short ? "var(--destructive)" : "var(--muted-foreground)"}
                strokeDasharray="3 3"
                label={{ value: `due ${p.dueOrders.join(", ")}`, position: "insideTopLeft", fontSize: 10, fill: p.short ? "var(--destructive)" : "var(--muted-foreground)" }}
              />
            ))}
            <Bar yAxisId="stock" dataKey="onHand" name="On hand" radius={[3, 3, 0, 0]} maxBarSize={36} isAnimationActive={false}>
              {points.map(p => <Cell key={p.t} fill={p.short ? "var(--destructive)" : "var(--chart-1)"} />)}
            </Bar>
            <Line yAxisId="demand" type="stepAfter" dataKey="demandCumulative" name="Promised (cumulative)" stroke="var(--chart-2)" strokeWidth={2} dot={false} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-center gap-4 text-[12px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-chart-1" />On hand</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-chart-2" />Promised (cumulative)</span>
        <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-destructive" />Short</span>
      </div>
    </figure>
  );
}

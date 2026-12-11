"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rupees, timeLabel } from "@sto/shared/browser";
import { ActivityIcon, AlertTriangleIcon, CheckCircle2Icon, EllipsisIcon, HistoryIcon, ShareIcon, XIcon } from "lucide-react";
import { useMemo } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { invalidateOperational } from "@/features/data/api/entities.api";
import { OptionsTable } from "@/features/options/options-table";
import { OrdersTable } from "@/features/orders/orders-table";
import { PlanCards } from "@/features/recommendations/plan-cards";
import { PlanCompare } from "@/features/recommendations/plan-compare";
import { useEmployee } from "@/features/session/session-context";
import { apiFetch, messageOf } from "@/lib/api/api-error";
import { cn } from "@/lib/utils/cn";
import { useAppUi } from "@/stores/app-ui.store";
import { boardQueries, type Board } from "./api/board.api";
import { ActivityList } from "./components/activity-list";
import { KpiTiles } from "./components/kpi-tiles";
import { StockTimelineChart } from "./components/stock-timeline-chart";
import { BRIEF_TABS, useBriefParams, type BriefTab } from "./use-brief-params";

const TAB_LABEL: Record<BriefTab, string> = { overview: "Overview", orders: "Orders", options: "Options", plans: "Plans", activity: "Activity" };

function HeaderIcon({ label, onClick, children, className }: { label: string; onClick?: () => void; children: React.ReactNode; className?: string }) {
  return (
    <Tooltip content={label} side="bottom">
      <button type="button" aria-label={label} onClick={onClick}
        className={cn("grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring", className)}>
        {children}
      </button>
    </Tooltip>
  );
}

function FilterBar({ board }: { board: Board }) {
  const { filters, set } = useBriefParams();
  const start = board.filters.horizonStart;
  const dateInput = "h-7 w-[8.5rem] rounded-md border border-input bg-background px-2 text-xs tabular-nums outline-none focus-visible:border-ring";
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Brief filters">
      <div className="flex items-center gap-1 rounded-lg border border-border bg-panel px-1.5 py-1">
        <span className="px-1 text-[12px] text-muted-foreground">Due</span>
        <input type="date" aria-label="From date" className={dateInput} min={start} value={filters.from ?? ""} onChange={e => set({ from: e.target.value })} />
        <span className="text-muted-foreground">–</span>
        <input type="date" aria-label="To date" className={dateInput} min={start} value={filters.to ?? ""} onChange={e => set({ to: e.target.value })} />
      </div>
      <Select size="sm" aria-label="Location" className="w-40" value={filters.location ?? ""} onValueChange={v => set({ location: v })}
        options={[{ value: "", label: "All locations" }, ...board.filters.locations.map(l => ({ value: l.id, label: l.name }))]} />
      {board.filters.products.length > 1 ? (
        <Select size="sm" aria-label="Product" className="w-44" value={filters.product ?? ""} onValueChange={v => set({ product: v })}
          options={[{ value: "", label: "All products" }, ...board.filters.products.map(p => ({ value: p.id, label: p.name }))]} />
      ) : null}
      <Select size="sm" aria-label="Customer tier" className="w-32" value={filters.tier ?? ""} onValueChange={v => set({ tier: v })}
        options={[{ value: "", label: "All tiers" }, ...board.filters.tiers.map(t => ({ value: t, label: t[0]!.toUpperCase() + t.slice(1) }))]} />
      {filters.location || filters.product || filters.tier || filters.from || filters.to ? (
        <Button variant="ghost" size="xs" onClick={() => set({ location: null, product: null, tier: null, from: null, to: null })}>Clear</Button>
      ) : null}
    </div>
  );
}

function Overview({ board, onShowOrders }: { board: Board; onShowOrders: () => void }) {
  const first = board.kpis.firstBreach ? board.orders.find(o => o.orderId === board.kpis.firstBreach!.orderId) : undefined;
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-[15px] leading-relaxed" data-testid="brief-summary">{board.summary}</p>
        {board.summaryByAgent ? <p className="text-[12px] text-muted-foreground">Summary written by the agent from tool results.</p> : null}
      </div>
      <KpiTiles board={board} />
      {first ? (
        <button type="button" onClick={onShowOrders} data-testid="first-breach"
          className="flex w-full items-start gap-3 rounded-xl border border-destructive/30 bg-danger-soft px-4 py-3 text-left transition-colors hover:border-destructive/50">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <span className="text-[14px] leading-snug">
            <span className="font-medium">First promise at risk: </span>
            {first.orderId} for {first.customerName} ({first.tier}) at {first.locationName}, due {timeLabel(first.due)}, short {first.short} of {first.units}
            {first.lateByHours !== null ? `, late by ${Math.round(first.lateByHours)} h without action` : ", not filled in the horizon without action"}.
          </span>
        </button>
      ) : (
        <div className="flex items-center gap-3 rounded-xl border border-border bg-panel px-4 py-3 text-[14px]">
          <CheckCircle2Icon className="size-4 text-success" aria-hidden /> Every promise in view is covered.
        </div>
      )}
      <section className="space-y-3">
        <h2 className="text-[18px] font-semibold">Stock vs promised</h2>
        {board.timelines.length ? (
          <div className="grid gap-6 [grid-template-columns:repeat(auto-fill,minmax(320px,1fr))]">
            {board.timelines.map(t => (
              <StockTimelineChart key={`${t.locationId}:${t.productId}`} title={`${t.locationName}${board.filters.products.length > 1 ? ` · ${t.productName}` : ""}`} points={t.points} />
            ))}
          </div>
        ) : <p className="text-[14px] text-muted-foreground">No orders at this location.</p>}
      </section>
    </div>
  );
}

function BriefSkeleton() {
  return (
    <div className="space-y-4 px-7 py-5" aria-busy>
      <Skeleton className="h-7 w-64" />
      <Skeleton className="h-4 w-full" />
      <div className="grid grid-cols-5 gap-3">{[0, 1, 2, 3, 4].map(i => <Skeleton key={i} className="h-20" />)}</div>
      <Skeleton className="h-56" />
    </div>
  );
}

/** The brief: our version of a nao story. Header, filters (URL), tabs; all numbers from the engine. */
export function BriefPanel({ className }: { className?: string }) {
  const { brief, tab, filters, conversationId, set: setParams, setTab, closeBrief } = useBriefParams();
  const live = useAppUi(s => s.briefLive);
  const setLive = useAppUi(s => s.setBriefLive);
  const employee = useEmployee();
  const qc = useQueryClient();
  const query = useQuery(boardQueries.board(filters, live));
  const board = query.data;

  const names = useMemo(() => ({
    orders: new Map((board?.orders ?? []).map(o => [o.orderId, o.customerName])),
    locations: new Map((board?.filters.locations ?? []).map(l => [l.id, l.name])),
  }), [board]);

  const title = board?.disruption?.title ?? "Stock and promises";
  const canRecord = employee.role === "manager" || employee.role === "purchasing";

  const share = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy the link");
    }
  };
  // Replay (trigger `replay`): recompute the brief now, and ask the agent to re-run its analysis.
  const replay = async () => {
    await qc.invalidateQueries({ queryKey: ["board"] });
    if (!canRecord) {
      toast.success("Brief recomputed from current data");
      return;
    }
    try {
      const run = await apiFetch<{ conversationId: string }>("/api/replay", { method: "POST", json: { conversationId, disruptionId: board?.disruption?.id ?? null } });
      if (run.conversationId !== conversationId) setParams({ c: run.conversationId });
      void qc.invalidateQueries({ queryKey: ["chat"] });
      toast.success("Brief recomputed", { description: "The planner is re-running its analysis in the chat." });
    } catch (error) {
      toast.error("Brief recomputed, but the analysis did not start", { description: messageOf(error) });
    }
  };
  const resolve = async () => {
    if (!board?.disruption) return;
    try {
      await apiFetch(`/api/disruptions/${board.disruption.id}`, { method: "PATCH", json: { status: "resolved" } });
      toast.success("Disruption resolved", { description: "Its changes were reverted." });
      await invalidateOperational(qc);
    } catch (error) {
      toast.error("Could not resolve", { description: messageOf(error) });
    }
  };
  const reset = async () => {
    try {
      await apiFetch("/api/reset", { method: "POST" });
      toast.success("Demo data restored");
      await invalidateOperational(qc);
      closeBrief();
    } catch (error) {
      toast.error("Could not reset", { description: messageOf(error) });
    }
  };

  return (
    <section aria-label="Brief" data-testid="brief-panel" data-brief={brief ?? ""}
      className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden border-border bg-background md:rounded-l-xl md:border-y md:border-l", className)}>
      <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border px-2">
        <HeaderIcon label="Close brief" onClick={closeBrief}><XIcon className="size-4" /></HeaderIcon>
        <h1 className="min-w-0 flex-1 truncate px-1 text-sm font-medium" title={title}>{title}</h1>
        <HeaderIcon label="Replay analysis" onClick={() => void replay()}><HistoryIcon className="size-4" /></HeaderIcon>
        <label className={cn("ml-1 flex h-8 cursor-pointer items-center gap-2 rounded-full border px-2.5 text-[13px] transition-colors", live ? "border-primary/40" : "border-border")}>
          <ActivityIcon className="size-3.5 text-muted-foreground" aria-hidden />
          Live
          <Switch checked={live} onCheckedChange={setLive} aria-label="Live brief" />
        </label>
        <HeaderIcon label="Copy link" onClick={() => void share()}><ShareIcon className="size-4" /></HeaderIcon>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="More brief actions" className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
              <EllipsisIcon className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {board?.disruption && canRecord ? <DropdownMenuItem onSelect={() => void resolve()}>Resolve disruption</DropdownMenuItem> : null}
            {canRecord ? <DropdownMenuItem onSelect={() => useAppUi.getState().setRecordDisruptionOpen(true)}>Record disruption…</DropdownMenuItem> : null}
            {employee.role === "manager" ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="danger" onSelect={() => void reset()}>Reset demo data</DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      {query.isPending ? <BriefSkeleton /> : query.isError || !board ? (
        <div className="p-6"><ErrorState error={query.error} onRetry={() => query.refetch()} /></div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="space-y-4 px-7 pt-5 pb-10">
            <div>
              <h2 className="text-[20px] font-semibold" data-testid="brief-title">{title}</h2>
              <p className="text-[13px] text-muted-foreground">
                {board.disruption ? `${board.disruption.type.replace(/_/g, " ")} · ${timeLabel(board.disruption.startsAt)} – ${timeLabel(board.disruption.endsAt)} · ` : ""}
                Budget {rupees(board.kpis.budget)} · data v{board.dataVersion}
              </p>
            </div>
            <FilterBar board={board} />
            <Tabs value={tab} onValueChange={v => setTab(v as BriefTab)}>
              <TabsList className="gap-1">
                {BRIEF_TABS.map(t => (
                  <TabsTrigger key={t} value={t} className="px-2.5">
                    {TAB_LABEL[t]}
                    {t === "orders" ? <span className="text-[11px] text-muted-foreground tabular-nums">{board.kpis.ordersAtRisk ? `${board.kpis.ordersAtRisk}/` : ""}{board.orders.length}</span> : null}
                  </TabsTrigger>
                ))}
              </TabsList>
              <TabsContent value="overview" className="pt-5"><Overview board={board} onShowOrders={() => setTab("orders")} /></TabsContent>
              <TabsContent value="orders" className="pt-3"><OrdersTable orders={board.orders} /></TabsContent>
              <TabsContent value="options" className="pt-3"><OptionsTable options={board.options} /></TabsContent>
              <TabsContent value="plans" className="space-y-6 pt-4">
                <PlanCards disruptionId={board.disruption?.id ?? null} />
                <PlanCompare comparison={board.comparison} names={names} highlight={board.settings.defaultStrategy} />
              </TabsContent>
              <TabsContent value="activity" className="pt-2"><ActivityList /></TabsContent>
            </Tabs>
          </div>
        </div>
      )}
    </section>
  );
}

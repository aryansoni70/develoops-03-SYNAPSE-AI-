"use client";

import { useQuery } from "@tanstack/react-query";
import { MailIcon, PhoneIcon, TruckIcon } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { SectionHeading } from "@/components/shell/page";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { OrderStatus, TierBadge } from "@/features/orders/order-status";
import { apiFetch } from "@/lib/api/api-error";
import type { ShopView as ShopData } from "@/lib/server/shop";

export function ShopView({ locationId }: { locationId: string }) {
  const query = useQuery({ queryKey: ["shop", locationId], queryFn: () => apiFetch<ShopData>(`/api/shop/${encodeURIComponent(locationId)}`), refetchInterval: 5_000 });
  if (query.isPending) return <div className="space-y-4"><Skeleton className="h-40" /><Skeleton className="h-32" /></div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const shop = query.data;
  return (
    <div className="space-y-8" data-testid="shop-view">
      <section>
        <SectionHeading title="Orders" />
        {shop.orders.length ? (
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-[13px]">
              <thead className="border-b border-border bg-panel">
                <tr>{["Order", "Customer", "Units", "Due", "Status", "Short"].map(h => <th key={h} className="px-4 py-2 text-left text-[12px] font-medium text-muted-foreground">{h}</th>)}</tr>
              </thead>
              <tbody>
                {shop.orders.map(o => (
                  <tr key={o.orderId} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-2 font-medium">{o.orderId}</td>
                    <td className="px-4 py-2"><span className="mr-2">{o.customerName}</span><TierBadge tier={o.tier} /></td>
                    <td className="px-4 py-2 tabular-nums">{o.units}</td>
                    <td className="px-4 py-2 whitespace-nowrap">{o.dueLabel}</td>
                    <td className="px-4 py-2"><OrderStatus state={o.state} atRisk={o.atRisk} lateByHours={o.lateByHours} /></td>
                    <td className="px-4 py-2 tabular-nums">{o.short || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : <EmptyState title="No orders for this shop" />}
      </section>

      <section>
        <SectionHeading title="Incoming stock" />
        {shop.incoming.length ? (
          <ul className="grid gap-2 sm:grid-cols-2">
            {shop.incoming.map(s => (
              <li key={s.id}>
                <div className="flex items-center gap-3 rounded-xl border border-border bg-background px-4 py-3">
                  <TruckIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <div className="min-w-0 flex-1 text-[13px]">
                    <div className="font-medium">{s.units} units from {s.from}</div>
                    <div className="text-muted-foreground">{s.id} · arrives {s.etaLabel}</div>
                  </div>
                  <Badge variant={s.status === "in_transit" ? "accent" : "neutral"}>{s.status.replace("_", " ")}</Badge>
                </div>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={TruckIcon} title="Nothing on the way" description="Approved transfers show up here." />}
      </section>

      <section>
        <SectionHeading title="Call list" />
        {shop.calls.length ? (
          <ul className="space-y-2" data-testid="call-list">
            {shop.calls.map(c => (
              <li key={c.orderId}>
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background px-4 py-3 text-[13px]">
                  {c.channel === "email" ? <MailIcon className="size-4 text-muted-foreground" aria-hidden /> : <PhoneIcon className="size-4 text-muted-foreground" aria-hidden />}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{c.customerName} · {c.orderId}</div>
                    <div className="text-muted-foreground">
                      Due {c.dueLabel}, short {c.short} of {c.units}{c.newTime ? ` · earliest ${c.newTime}` : " · no date yet"}
                    </div>
                  </div>
                  {c.phone ? <a className="text-primary hover:underline" href={`tel:${c.phone}`}>{c.phone}</a> : null}
                  {c.email ? <a className="text-primary hover:underline" href={`mailto:${c.email}`}>{c.email}</a> : null}
                  {c.task ? <Badge variant={c.task.status === "done" ? "success" : c.task.status === "blocked" ? "danger" : "accent"}>{c.task.id} · {c.task.status.replace("_", " ")}</Badge> : null}
                  <p className="basis-full rounded-lg bg-panel px-3 py-2 text-[13px] leading-relaxed text-foreground/80" data-testid="call-message">&ldquo;{c.message}&rdquo;</p>
                </div>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={PhoneIcon} title="No calls needed" description="Every order at this shop is covered." />}
      </section>
    </div>
  );
}

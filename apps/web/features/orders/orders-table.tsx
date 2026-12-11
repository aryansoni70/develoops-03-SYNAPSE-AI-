"use client";

import { timeLabel } from "@sto/shared/browser";
import { LockIcon } from "lucide-react";
import { EmptyState } from "@/components/feedback/states";
import { Switch } from "@/components/ui/switch";
import type { BoardOrder } from "@/features/brief/api/board.api";
import { EditableCell } from "@/features/brief/components/editable-cell";
import { usePatchEntity } from "@/features/data/api/entities.api";
import { useEmployee } from "@/features/session/session-context";
import { OrderStatus, TierBadge } from "./order-status";

export const TH = "px-2 py-2 text-left text-[12px] font-medium text-muted-foreground whitespace-nowrap";
export const TD = "px-2 py-1.5 align-middle whitespace-nowrap";

/** Orders tab: inline deadline / units edit and lock toggle (manager). */
export function OrdersTable({ orders }: { orders: BoardOrder[] }) {
  const patch = usePatchEntity("orders");
  const canEdit = useEmployee().role === "manager";
  if (!orders.length) return <EmptyState title="No orders match these filters" description="Clear a filter to see more orders." />;
  const sorted = [...orders].sort((a, b) => Number(b.atRisk) - Number(a.atRisk) || a.due.localeCompare(b.due));
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]" data-testid="orders-table">
        <thead className="border-b border-border">
          <tr>
            <th className={TH}>Order</th>
            <th className={TH}>Customer</th>
            <th className={TH}>Location</th>
            <th className={`${TH} text-right`}>Units</th>
            <th className={TH}>Due</th>
            <th className={TH}>Status</th>
            <th className={`${TH} text-right`}>Short</th>
            <th className={`${TH} text-right`}>Score</th>
            <th className={TH}>Lock</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map(o => (
            <tr key={o.orderId} data-order={o.orderId} className="border-b border-border/60 last:border-0 hover:bg-panel">
              <td className={`${TD} font-medium`}>{o.orderId}</td>
              <td className={TD}>
                <div className="flex items-center gap-2">
                  <span className="max-w-40 truncate">{o.customerName}</span>
                  <TierBadge tier={o.tier} />
                </div>
              </td>
              <td className={`${TD} text-muted-foreground`}>{o.locationName}</td>
              <td className={`${TD} text-right`}>
                <EditableCell label={`Units for ${o.orderId}`} type="number" min={1} value={o.units} disabled={!canEdit}
                  onSave={v => patch.mutateAsync({ id: o.orderId, patch: { units: Number(v) }, label: `${o.orderId} units → ${v}` })} />
              </td>
              <td className={TD}>
                <EditableCell label={`Due time for ${o.orderId}`} type="datetime-local" value={o.due} display={timeLabel(o.due)} disabled={!canEdit}
                  onSave={v => patch.mutateAsync({ id: o.orderId, patch: { due: v }, label: `${o.orderId} due → ${timeLabel(v)}` })} />
              </td>
              <td className={TD}><OrderStatus state={o.state} atRisk={o.atRisk} lateByHours={o.lateByHours} /></td>
              <td className={`${TD} text-right tabular-nums ${o.short ? "text-destructive" : "text-muted-foreground"}`}>{o.short || "—"}</td>
              <td className={`${TD} text-right tabular-nums text-muted-foreground`}>{o.score?.total.toFixed(2) ?? "—"}</td>
              <td className={TD}>
                <span className="inline-flex items-center gap-1.5">
                  <Switch checked={o.locked} disabled={!canEdit} aria-label={`Lock ${o.orderId}`}
                    onCheckedChange={v => patch.mutate({ id: o.orderId, patch: { locked: v }, label: `${o.orderId} ${v ? "locked" : "unlocked"}` })} />
                  {o.locked ? <LockIcon className="size-3 text-muted-foreground" aria-hidden /> : null}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

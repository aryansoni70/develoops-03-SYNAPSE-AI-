"use client";

import { rupees, timeLabel } from "@sto/shared/browser";
import { EmptyState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import type { BoardOption } from "@/features/brief/api/board.api";
import { EditableCell } from "@/features/brief/components/editable-cell";
import { usePatchEntity } from "@/features/data/api/entities.api";
import { useEmployee } from "@/features/session/session-context";
import { TD, TH } from "@/features/orders/orders-table";

const KIND_LABEL: Record<string, string> = {
  warehouse_transfer: "Warehouse transfer",
  backup_supplier: "Backup supplier",
  expedite: "Expedite",
  reroute: "Reroute",
};

/** Options tab: every supply option with inline ETA / capacity / cost edits. */
export function OptionsTable({ options }: { options: BoardOption[] }) {
  const patch = usePatchEntity("options");
  const role = useEmployee().role;
  const canEdit = role === "manager" || role === "purchasing";
  if (!options.length) return <EmptyState title="No supply options" description="Add options in Data → Options or import them." />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px]" data-testid="options-table">
        <thead className="border-b border-border">
          <tr>
            <th className={TH}>Option</th>
            <th className={TH}>Kind</th>
            <th className={TH}>Source</th>
            <th className={TH}>To</th>
            <th className={TH}>ETA</th>
            <th className={`${TH} text-right`}>Capacity</th>
            <th className={`${TH} text-right`}>Left</th>
            <th className={`${TH} text-right`}>₹ / unit</th>
            <th className={TH}>In time for</th>
          </tr>
        </thead>
        <tbody>
          {options.map(o => (
            <tr key={o.id} data-option={o.id} className="border-b border-border/60 last:border-0 hover:bg-panel">
              <td className={`${TD} font-medium`}>{o.id}</td>
              <td className={TD}>{KIND_LABEL[o.kind] ?? o.kind}</td>
              <td className={TD}>
                <span className="inline-flex items-center gap-1.5">
                  {o.sourceName}
                  {o.supplierStatus && o.supplierStatus !== "active" ? <Badge variant="danger" className="capitalize">{o.supplierStatus}</Badge> : null}
                  {!o.usable ? <Badge variant="neutral">Unavailable</Badge> : null}
                </span>
              </td>
              <td className={`${TD} text-muted-foreground`}>{o.destinationNames.join(", ")}</td>
              <td className={TD}>
                <EditableCell label={`ETA for ${o.id}`} type="datetime-local" value={o.eta} display={timeLabel(o.eta)} disabled={!canEdit}
                  onSave={v => patch.mutateAsync({ id: o.id, patch: { eta: v }, label: `${o.id} ETA → ${timeLabel(v)}` })} />
              </td>
              <td className={`${TD} text-right`}>
                <EditableCell label={`Capacity for ${o.id}`} type="number" min={0} value={o.capacity} disabled={!canEdit}
                  onSave={v => patch.mutateAsync({ id: o.id, patch: { capacity: Number(v) }, label: `${o.id} capacity → ${v}` })} />
              </td>
              <td className={`${TD} text-right tabular-nums text-muted-foreground`}>{o.capacityLeft}</td>
              <td className={`${TD} text-right`}>
                <EditableCell label={`Cost per unit for ${o.id}`} type="number" min={0} value={o.costPerUnit} display={rupees(o.costPerUnit)} disabled={!canEdit}
                  onSave={v => patch.mutateAsync({ id: o.id, patch: { costPerUnit: Number(v) }, label: `${o.id} cost → ${rupees(Number(v))}/unit` })} />
              </td>
              <td className={`${TD} text-muted-foreground`}>{o.landsInTimeFor.length ? o.landsInTimeFor.join(", ") : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

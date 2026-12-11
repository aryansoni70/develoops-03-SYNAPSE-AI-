"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { rupees, timeLabel } from "@sto/shared/browser";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { disruptionQueries } from "@/features/disruptions/api/disruptions.api";
import { ImportTab } from "@/features/import/components/import-tab";
import { useEmployee } from "@/features/session/session-context";
import { apiFetch, messageOf } from "@/lib/api/api-error";
import { invalidateOperational } from "../api/entities.api";
import { EntityTable, type Column } from "./entity-table";

const money = (v: unknown) => (typeof v === "number" ? rupees(v) : "—");

const TABS: { id: string; label: string; entity?: Parameters<typeof EntityTable>[0]["name"]; columns?: Column[]; rowId?: (r: Record<string, unknown>) => string; editors?: string[] }[] = [
  {
    id: "inventory", label: "Inventory", entity: "inventory", editors: ["manager"],
    rowId: r => `${r.locationId}:${r.productId}`,
    columns: [
      { key: "locationId", label: "Location" }, { key: "productId", label: "Product" },
      { key: "onHand", label: "On hand", edit: "number", align: "right" }, { key: "reserved", label: "Reserved", edit: "number", align: "right" },
      { key: "safetyStock", label: "Safety stock", edit: "number", align: "right" },
    ],
  },
  {
    id: "orders", label: "Orders", entity: "orders", editors: ["manager"],
    columns: [
      { key: "id", label: "Order" }, { key: "customerId", label: "Customer" }, { key: "locationId", label: "Location" },
      { key: "units", label: "Units", edit: "number", align: "right" }, { key: "due", label: "Due", edit: "datetime" },
      { key: "unitPrice", label: "Price", align: "right", format: money }, { key: "latePenaltyPerDay", label: "Penalty / day", edit: "number", align: "right" },
      { key: "locked", label: "Locked", edit: "boolean" }, { key: "status", label: "Status", edit: { options: ["open", "fulfilled", "cancelled"] } },
    ],
  },
  {
    id: "customers", label: "Customers", entity: "customers", editors: ["manager"],
    columns: [
      { key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "tier", label: "Tier", edit: { options: ["strategic", "key", "standard"] } },
      { key: "customerSince", label: "Since" }, { key: "lifetimeRevenue", label: "Lifetime revenue", edit: "number", align: "right" },
      { key: "marginPct", label: "Margin %", edit: "number", align: "right" }, { key: "phone", label: "Phone" }, { key: "email", label: "Email" },
      { key: "preferredChannel", label: "Channel" },
    ],
  },
  {
    id: "suppliers", label: "Suppliers", entity: "suppliers", editors: ["manager", "purchasing"],
    columns: [
      { key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "kind", label: "Kind" },
      { key: "status", label: "Status", edit: { options: ["active", "paused", "blocked"] } }, { key: "city", label: "City" },
      { key: "reliability", label: "Reliability", align: "right" }, { key: "phone", label: "Phone" }, { key: "email", label: "Email" },
    ],
  },
  {
    id: "options", label: "Options", entity: "options", editors: ["manager", "purchasing"],
    columns: [
      { key: "id", label: "Option" }, { key: "kind", label: "Kind" }, { key: "supplierId", label: "Supplier" }, { key: "sourceLocationId", label: "From" },
      { key: "destinations", label: "To" }, { key: "eta", label: "ETA", edit: "datetime" }, { key: "capacity", label: "Capacity", edit: "number", align: "right" },
      { key: "costPerUnit", label: "₹ / unit", edit: "number", align: "right" }, { key: "vehicleId", label: "Vehicle" },
    ],
  },
  {
    id: "shipments", label: "Shipments", entity: "shipments", editors: ["manager", "purchasing"],
    columns: [
      { key: "id", label: "Shipment" }, { key: "supplierId", label: "Supplier" }, { key: "sourceLocationId", label: "From" },
      { key: "destinationLocationId", label: "To" }, { key: "units", label: "Units", edit: "number", align: "right" },
      { key: "eta", label: "ETA", edit: "datetime" }, { key: "status", label: "Status", edit: { options: ["scheduled", "in_transit", "received", "cancelled"] } },
      { key: "origin", label: "Origin" },
    ],
  },
  {
    id: "vehicles", label: "Vehicles", entity: "vehicles", editors: ["manager"],
    columns: [
      { key: "id", label: "Vehicle" }, { key: "kind", label: "Kind" }, { key: "capacityUnits", label: "Capacity", edit: "number", align: "right" },
      { key: "currentLocationId", label: "At" }, { key: "status", label: "Status", edit: { options: ["available", "in_transit", "maintenance"] } },
      { key: "driverEmployeeId", label: "Driver" },
    ],
  },
  {
    id: "employees", label: "Employees", entity: "employees", editors: ["manager"],
    columns: [
      { key: "id", label: "ID" }, { key: "name", label: "Name" }, { key: "role", label: "Role", format: v => String(v).replace(/_/g, " ") },
      { key: "locationId", label: "Location" }, { key: "onShift", label: "On shift", edit: "boolean" }, { key: "phone", label: "Phone" }, { key: "email", label: "Email" },
    ],
  },
  { id: "disruptions", label: "Disruptions" },
  { id: "import", label: "Import" },
];

function DisruptionsTab() {
  const query = useQuery(disruptionQueries.list());
  const qc = useQueryClient();
  const role = useEmployee().role;
  const router = useRouter();
  if (query.isPending) return <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-12" />)}</div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data.length) return <EmptyState title="No disruptions recorded" description="Record one from the sidebar card." />;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full border-collapse text-[13px]" data-testid="table-disruptions">
        <thead className="border-b border-border bg-panel">
          <tr>{["Title", "Type", "Window", "Changes", "Status", ""].map(h => <th key={h} className="px-3 py-2 text-left text-[12px] font-medium text-muted-foreground">{h}</th>)}</tr>
        </thead>
        <tbody>
          {query.data.map(d => (
            <tr key={d.id} className="border-b border-border/60 last:border-0">
              <td className="px-3 py-2 font-medium">{d.title}</td>
              <td className="px-3 py-2">{d.type.replace(/_/g, " ")}</td>
              <td className="px-3 py-2 whitespace-nowrap">{timeLabel(d.startsAt)} – {timeLabel(d.endsAt)}</td>
              <td className="px-3 py-2 tabular-nums">{d.effects}</td>
              <td className="px-3 py-2"><Badge variant={d.status === "active" ? "danger" : "neutral"}>{d.status}</Badge></td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                <Button size="xs" variant="ghost" onClick={() => router.push(`/?brief=${d.id}${d.conversationId ? `&c=${d.conversationId}` : ""}`)}>Open brief</Button>
                {d.status === "active" && (role === "manager" || role === "purchasing") ? (
                  <Button size="xs" variant="outline" onClick={async () => {
                    try {
                      await apiFetch(`/api/disruptions/${d.id}`, { method: "PATCH", json: { status: "resolved" } });
                      toast.success("Disruption resolved", { description: "Its changes were reverted." });
                    } catch (e) {
                      toast.error("Could not resolve", { description: messageOf(e) });
                    } finally {
                      await invalidateOperational(qc);
                    }
                  }}>Resolve</Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** `/data`: one tab per table; the tab is in the URL (`?tab=orders`). */
export function DataTabs() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const role = useEmployee().role;
  const tab = TABS.some(t => t.id === params.get("tab")) ? params.get("tab")! : "inventory";
  return (
    <Tabs value={tab} onValueChange={v => router.replace(`${pathname}?tab=${v}`, { scroll: false })}>
      <TabsList className="mb-5 gap-0 overflow-x-auto">
        {TABS.map(t => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}
      </TabsList>
      {TABS.map(t => (
        <TabsContent key={t.id} value={t.id}>
          {t.entity && t.columns ? (
            <EntityTable name={t.entity} columns={t.columns} rowId={t.rowId ?? (r => String(r.id))} canEdit={(t.editors ?? []).includes(role)} />
          ) : t.id === "disruptions" ? <DisruptionsTab /> : <ImportTab />}
        </TabsContent>
      ))}
    </Tabs>
  );
}

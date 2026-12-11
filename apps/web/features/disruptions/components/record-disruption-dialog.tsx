"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { boardQueries } from "@/features/brief/api/board.api";
import { entityQueries, invalidateOperational } from "@/features/data/api/entities.api";
import { apiFetch, messageOf } from "@/lib/api/api-error";
import { useAppUi } from "@/stores/app-ui.store";

type DisruptionType =
  | "supplier_shutdown" | "supplier_capacity" | "shipment_delay" | "quality_reject" | "location_outage"
  | "demand_spike" | "order_change" | "budget_cut" | "option_change" | "staff_unavailable";

const TYPES: { value: DisruptionType; label: string }[] = [
  { value: "supplier_shutdown", label: "Supplier shut down" },
  { value: "supplier_capacity", label: "Supplier capacity cut" },
  { value: "shipment_delay", label: "Shipment or option delayed" },
  { value: "option_change", label: "Option changed (ETA, cost, capacity)" },
  { value: "quality_reject", label: "Quality reject (stock lost)" },
  { value: "location_outage", label: "Location unavailable" },
  { value: "order_change", label: "Customer order changed" },
  { value: "demand_spike", label: "Demand spike" },
  { value: "budget_cut", label: "Budget cut" },
  { value: "staff_unavailable", label: "Staff unavailable" },
];

interface Row { id: string; name?: string; status?: string; locationId?: string; productId?: string; onHand?: number; eta?: string; supplierId?: string | null; destinationLocationId?: string }

interface Created { disruption: { id: string; title: string }; conversationId: string | null; effects: unknown[] }

/** F1 · Record a disruption: type, entity, window, magnitude, note. Saves, applies effects, opens the brief. */
export function RecordDisruptionDialog() {
  const open = useAppUi(s => s.recordDisruptionOpen);
  const setOpen = useAppUi(s => s.setRecordDisruptionOpen);
  const router = useRouter();
  const qc = useQueryClient();
  const board = useQuery({ ...boardQueries.board({}, false), enabled: open });
  const suppliers = useQuery({ ...entityQueries.list<Row>("suppliers"), enabled: open });
  const shipments = useQuery({ ...entityQueries.list<Row>("shipments"), enabled: open });
  const employees = useQuery({ ...entityQueries.list<Row>("employees"), enabled: open });
  const inventory = useQuery({ ...entityQueries.list<Row>("inventory"), enabled: open });

  const [type, setType] = useState<DisruptionType>("supplier_shutdown");
  const [entity, setEntity] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [days, setDays] = useState("7");
  const [magnitude, setMagnitude] = useState<Record<string, string>>({});
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const horizonStart = board.data?.filters.horizonStart;
  useEffect(() => {
    if (open && horizonStart && !startsAt) setStartsAt(`${horizonStart}T00:00`);
  }, [open, horizonStart, startsAt]);

  const locationName = useMemo(() => new Map((board.data?.filters.locations ?? []).map(l => [l.id, l.name])), [board.data]);

  const entities = useMemo((): { value: string; label: string }[] => {
    switch (type) {
      case "supplier_shutdown":
      case "supplier_capacity":
        return (suppliers.data ?? []).map(s => ({ value: `supplier:${s.id}`, label: `${s.name} (${s.id})${s.status !== "active" ? ` · ${s.status}` : ""}` }));
      case "shipment_delay":
        return [
          ...(shipments.data ?? []).filter(s => s.status === "scheduled" || s.status === "in_transit").map(s => ({ value: `shipment:${s.id}`, label: `Shipment ${s.id} → ${locationName.get(s.destinationLocationId ?? "") ?? ""}`.trim() })),
          ...(board.data?.options ?? []).map(o => ({ value: `option:${o.id}`, label: `Option ${o.id} · ${o.sourceName}` })),
        ];
      case "option_change":
        return (board.data?.options ?? []).map(o => ({ value: `option:${o.id}`, label: `${o.id} · ${o.sourceName}` }));
      case "quality_reject":
        return (inventory.data ?? []).map(r => ({ value: `inventory:${r.locationId}:${r.productId}`, label: `${locationName.get(r.locationId!) ?? r.locationId} · ${r.productId} (${r.onHand} on hand)` }));
      case "location_outage":
      case "demand_spike":
        return (board.data?.filters.locations ?? []).map(l => ({ value: `location:${l.id}`, label: l.name }));
      case "order_change":
        return (board.data?.orders ?? []).map(o => ({ value: `order:${o.orderId}`, label: `${o.orderId} · ${o.customerName}` }));
      case "budget_cut":
        return [{ value: "settings:default", label: "Disruption budget" }];
      case "staff_unavailable":
        return (employees.data ?? []).map(e => ({ value: `employee:${e.id}`, label: `${e.name} (${e.id})` }));
    }
  }, [type, suppliers.data, shipments.data, board.data, inventory.data, employees.data, locationName]);

  useEffect(() => {
    if (!entities.some(e => e.value === entity)) setEntity(entities[0]?.value ?? "");
  }, [entities, entity]);

  const reset = () => {
    setType("supplier_shutdown");
    setEntity("");
    setStartsAt("");
    setDays("7");
    setMagnitude({});
    setNote("");
    setError(null);
  };

  const save = useMutation({
    mutationFn: () => {
      const [entityType, ...rest] = entity.split(":");
      const mag: Record<string, number | string> = {};
      for (const [k, v] of Object.entries(magnitude)) {
        if (v === "") continue;
        mag[k] = k === "due" ? v : Number(v);
      }
      return apiFetch<Created>("/api/disruptions", {
        method: "POST",
        json: { type, entityType, entityId: rest.join(":"), startsAt, days: Number(days) || undefined, magnitude: mag, note: note.trim() || undefined },
      });
    },
    onSuccess: async created => {
      toast.success(created.disruption.title, { description: `${created.effects.length} change${created.effects.length === 1 ? "" : "s"} applied` });
      await invalidateOperational(qc);
      setOpen(false);
      reset();
      router.push(`/?brief=${created.disruption.id}${created.conversationId ? `&c=${created.conversationId}` : ""}`);
    },
    onError: e => setError(messageOf(e)),
  });

  const magnitudeField = (key: string, label: string, hint?: string, inputType: "number" | "datetime-local" = "number") => (
    <Field key={key} label={label} htmlFor={`mag-${key}`} hint={hint}>
      <Input id={`mag-${key}`} type={inputType} value={magnitude[key] ?? ""} onChange={e => setMagnitude(m => ({ ...m, [key]: e.target.value }))} />
    </Field>
  );

  return (
    <Dialog open={open} onOpenChange={o => { setOpen(o); if (!o) setError(null); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Record disruption</DialogTitle>
          <DialogDescription>Saving applies the change to the data and opens its brief.</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={e => {
            e.preventDefault();
            setError(null);
            if (!entity) return setError("Pick what is affected.");
            save.mutate();
          }}
          className="contents"
        >
          <DialogBody className="grid gap-3.5">
            <Field label="Type" htmlFor="d-type">
              <Select id="d-type" value={type} onValueChange={v => { setType(v as DisruptionType); setMagnitude({}); }} options={TYPES} />
            </Field>
            <Field label="Affected" htmlFor="d-entity">
              <Select id="d-entity" value={entity} onValueChange={setEntity} options={entities} placeholder="Loading…" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Starts" htmlFor="d-start">
                <Input id="d-start" type="datetime-local" value={startsAt} onChange={e => setStartsAt(e.target.value)} required />
              </Field>
              <Field label="Days" htmlFor="d-days">
                <Input id="d-days" type="number" min={1} max={60} value={days} onChange={e => setDays(e.target.value)} />
              </Field>
            </div>
            {type === "supplier_capacity" ? magnitudeField("pct", "Capacity left (%)", "e.g. 50 means half") : null}
            {type === "shipment_delay" ? magnitudeField("hours", "Delay (hours)") : null}
            {type === "option_change" ? <div className="grid grid-cols-3 gap-3">{magnitudeField("hours", "Delay (h)")}{magnitudeField("costPerUnit", "₹ / unit")}{magnitudeField("capacity", "Capacity")}</div> : null}
            {type === "quality_reject" ? magnitudeField("units", "Units lost") : null}
            {type === "order_change" ? <div className="grid grid-cols-2 gap-3">{magnitudeField("due", "New due time", undefined, "datetime-local")}{magnitudeField("units", "New units")}</div> : null}
            {type === "budget_cut" ? magnitudeField("budget", "New budget (₹)") : null}
            <Field label="Note" htmlFor="d-note">
              <Textarea id="d-note" rows={2} value={note} onChange={e => setNote(e.target.value)} placeholder="What happened, who told us" />
            </Field>
            {error ? <p role="alert" className="text-[13px] text-destructive">{error}</p> : null}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={save.isPending}>Record</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

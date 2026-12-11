"use client";

/**
 * Edit mode of a plan card (docs/08 "Edit"): every action row becomes a form. Each change is
 * validated on the server against current data (debounced); the impact and field errors update
 * live, and Save is disabled while errors exist.
 */
import { useQuery } from "@tanstack/react-query";
import { OPTION_ACTION, rupees, type ActionType, type PlanActionInput } from "@sto/shared/browser";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, messageOf } from "@/lib/api/api-error";
import { cn } from "@/lib/utils/cn";
import { recommendationQueries, saveEdit, validateEdit, type EditChoices, type LiveValidation, type RecommendationView } from "./api/recommendations.api";
import { ACTION_VERB, ROLE_LABEL } from "./recommendation-card";

const ADDABLE: ActionType[] = ["transfer", "buy", "reroute", "reallocate", "call_customer"];
const NEEDS_OPTION: ActionType[] = ["transfer", "buy", "expedite", "reroute"];
const ADD_LABEL: Record<string, string> = { transfer: "Transfer", buy: "Buy", reroute: "Reroute", reallocate: "Reallocate", call_customer: "Call customer" };

function nextId(actions: PlanActionInput[]): string {
  const used = new Set(actions.map(a => a.id));
  let n = actions.length + 1;
  while (used.has(`A${n}`)) n++;
  return `A${n}`;
}

function Field({ label, error, children, className }: { label: string; error?: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-[11.5px] font-medium text-muted-foreground">{label}</span>
      {children}
      {error ? <span className="text-[11.5px] text-danger" data-testid="field-error">{error}</span> : null}
    </label>
  );
}

function ActionForm({ action, index, choices, errors, onChange, onRemove }: {
  action: PlanActionInput;
  index: number;
  choices: EditChoices;
  errors: Record<string, string>;
  onChange: (next: PlanActionInput) => void;
  onRemove: () => void;
}) {
  const set = (patch: Partial<PlanActionInput>) => onChange({ ...action, ...patch });
  const option = choices.options.find(o => o.id === action.optionId);
  const productId = option?.productId ?? action.productId ?? choices.orders.find(o => action.forOrderIds.includes(o.id))?.productId ?? null;
  const isCall = action.type === "call_customer";
  const options = choices.options.filter(o => OPTION_ACTION[o.kind as keyof typeof OPTION_ACTION] === action.type);
  const destinations = option ? choices.locations.filter(l => option.destinations.includes(l.id)) : choices.locations;
  const roles = choices.actionRoles[action.type] ?? [];
  const people = choices.employees.filter(e => roles.includes(e.role)).sort((a, b) => Number(b.onShift) - Number(a.onShift));
  const orders = isCall
    ? choices.orders
    : choices.orders.filter(o => (!productId || o.productId === productId) && o.locationId === action.toLocationId);
  const locationName = (id: string) => choices.locations.find(l => l.id === id)?.name ?? id;

  return (
    <li className="space-y-2.5 py-3" data-testid="edit-action" data-action-type={action.type}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium">{index + 1}. {ACTION_VERB[action.type] ?? action.type}</span>
        <Button size="icon-sm" variant="ghost" onClick={onRemove} aria-label={`Remove action ${index + 1}`}><Trash2Icon /></Button>
      </div>
      <div className="grid gap-2.5 sm:grid-cols-2">
        {NEEDS_OPTION.includes(action.type) ? (
          <Field label="Source (option)" error={errors.optionId ?? errors.type} className="sm:col-span-2">
            <Select
              size="sm"
              value={action.optionId ?? ""}
              onValueChange={v => {
                const o = choices.options.find(x => x.id === v);
                set({ optionId: v, shipmentId: o?.shipmentId ?? null, toLocationId: o && !o.destinations.includes(action.toLocationId) ? o.destinations[0] ?? action.toLocationId : action.toLocationId });
              }}
              placeholder="Pick a source"
              aria-label="Source option"
              options={options.map(o => ({ value: o.id, label: `${o.id} · ${o.sourceName} · ${o.productName} · by ${o.etaLabel} · ${rupees(o.costPerUnit)}/unit · ${o.capacityLeft} left` }))}
            />
          </Field>
        ) : null}
        {action.type === "reallocate" ? (
          <>
            <Field label="Product" error={errors.productId}>
              <Select size="sm" value={action.productId ?? ""} onValueChange={v => set({ productId: v })} aria-label="Product" options={choices.products.map(p => ({ value: p.id, label: p.name }))} />
            </Field>
            <Field label="From" error={errors.fromLocationId}>
              <Select size="sm" value={action.fromLocationId ?? ""} onValueChange={v => set({ fromLocationId: v })} aria-label="From location" options={choices.locations.map(l => ({ value: l.id, label: l.name }))} />
            </Field>
          </>
        ) : null}
        {!isCall ? (
          <>
            <Field label="Units" error={errors.units}>
              <Input type="number" min={1} step={1} value={Number.isFinite(action.units) ? action.units : ""} onChange={e => set({ units: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className="h-7 text-[13px]" aria-label="Units" />
            </Field>
            <Field label="Destination" error={errors.toLocationId}>
              <Select size="sm" value={action.toLocationId} onValueChange={v => set({ toLocationId: v, forOrderIds: [] })} aria-label="Destination" options={destinations.map(l => ({ value: l.id, label: l.name }))} />
            </Field>
          </>
        ) : null}
        <Field label="Assignee" error={errors.assigneeId}>
          <Select
            size="sm"
            value={action.assigneeId ?? ""}
            onValueChange={v => set({ assigneeId: v })}
            placeholder="Pick someone"
            aria-label="Assignee"
            options={people.map(e => ({ value: e.id, label: `${e.name} (${ROLE_LABEL[e.role] ?? e.role})${e.locationId ? ` · ${locationName(e.locationId)}` : ""}${e.onShift ? "" : " · off shift"}`, disabled: !e.onShift }))}
          />
        </Field>
        {isCall ? (
          <Field label="Order" error={errors.forOrderIds}>
            <Select
              size="sm"
              value={action.forOrderIds[0] ?? ""}
              onValueChange={v => {
                const o = choices.orders.find(x => x.id === v);
                set({ forOrderIds: [v], toLocationId: o?.locationId ?? action.toLocationId, productId: o?.productId ?? null });
              }}
              placeholder="Pick the order"
              aria-label="Order to call about"
              options={orders.map(o => ({ value: o.id, label: `${o.id} · ${o.customerName}${o.atRisk ? " · at risk" : ""}` }))}
            />
          </Field>
        ) : (
          <Field label="For orders" error={errors.forOrderIds} className="sm:col-span-2">
            <div className="flex flex-wrap gap-x-4 gap-y-1.5" role="group" aria-label="Linked orders">
              {orders.length ? orders.map(o => (
                <label key={o.id} className="flex items-center gap-1.5 text-[12.5px]">
                  <Checkbox
                    checked={action.forOrderIds.includes(o.id)}
                    onCheckedChange={c => set({ forOrderIds: c ? [...action.forOrderIds, o.id] : action.forOrderIds.filter(x => x !== o.id) })}
                  />
                  <span>{o.id} {o.customerName}</span>
                  <span className={cn("text-muted-foreground", o.atRisk && "text-danger")}>· due {o.dueLabel}{o.atRisk ? " · at risk" : ""}</span>
                </label>
              )) : <span className="text-[12.5px] text-muted-foreground">No orders for this product at {locationName(action.toLocationId)}.</span>}
            </div>
          </Field>
        )}
        <Field label="Instruction (optional)" className="sm:col-span-2">
          <Textarea rows={2} value={action.instructions ?? ""} maxLength={600} onChange={e => set({ instructions: e.target.value || null })} className="text-[13px]" aria-label="Instruction" />
        </Field>
      </div>
      {errors.cost || errors.eta ? <p className="text-[12px] text-danger">{errors.cost ?? errors.eta}</p> : null}
    </li>
  );
}

export function EditActions({ card, initial, onCancel, onSaved }: {
  card: RecommendationView;
  initial: PlanActionInput[];
  onCancel: () => void;
  onSaved: (rec: RecommendationView) => void;
}) {
  const choices = useQuery(recommendationQueries.choices());
  const [actions, setActions] = useState<PlanActionInput[]>(initial);
  const [live, setLive] = useState<LiveValidation | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const seq = useRef(0);

  // Debounced live validation of every change.
  useEffect(() => {
    const n = ++seq.current;
    const controller = new AbortController();
    setChecking(true);
    const timer = setTimeout(() => {
      validateEdit(card.id, actions, controller.signal)
        .then(r => { if (n === seq.current) setLive(r.validation); })
        .catch(e => { if (!controller.signal.aborted && n === seq.current) toast.error(messageOf(e)); })
        .finally(() => { if (n === seq.current) setChecking(false); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [actions, card.id]);

  const errorsFor = useMemo(() => {
    const map = new Map<string, Record<string, string>>();
    for (const e of live?.errors ?? []) {
      const m = map.get(e.actionId) ?? {};
      m[e.field] ??= e.message;
      map.set(e.actionId, m);
    }
    return map;
  }, [live]);

  const add = (type: ActionType) => {
    const first = actions[0];
    setActions(list => [...list, { id: nextId(list), type, units: type === "call_customer" ? 0 : 1, toLocationId: first?.toLocationId ?? choices.data?.locations[0]?.id ?? "", forOrderIds: [], optionId: null, assigneeId: null }]);
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await saveEdit(card.id, actions);
      toast.success(`Saved as revision ${r.recommendation.revision}`);
      onSaved(r.recommendation);
    } catch (e) {
      const body = e instanceof ApiError ? (e.body as { validation?: LiveValidation } | undefined) : undefined;
      if (body?.validation) setLive(body.validation);
      toast.error(messageOf(e));
    } finally {
      setSaving(false);
    }
  };

  if (choices.isPending) return <div className="p-4"><Skeleton className="h-32 w-full" /></div>;
  if (!choices.data) return <p className="px-4 py-3 text-[13px] text-danger">Could not load the edit form. {messageOf(choices.error)}</p>;
  const hasErrors = (live?.errors.length ?? 0) > 0 || actions.length === 0;
  const orphanErrors = (live?.errors ?? []).filter(e => !actions.some(a => a.id === e.actionId));

  return (
    <div data-testid="edit-plan">
      <div className="space-y-1 border-b border-border bg-panel px-4 py-2.5 text-[13px]" data-testid="live-impact" aria-live="polite">
        {live ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <span><span className="text-muted-foreground">Saves </span>{live.impact.saved.map(s => `${s.orderId} ${s.customerName}`).join(", ") || "no orders"}</span>
              <span className="font-medium tabular-nums">{rupees(live.totals.cost)} <span className="font-normal text-muted-foreground">of {rupees(live.budgetLeft)} left</span></span>
            </div>
            {live.impact.lost.length ? <p className="text-danger"><span className="text-muted-foreground">Loses </span>{live.impact.lost.map(s => `${s.orderId} ${s.customerName}`).join(", ")}</p> : null}
            {live.warnings.length ? <p className="text-[12.5px] text-warning">{live.warnings.map(w => w.message).join(" ")}</p> : null}
          </>
        ) : <span className="text-muted-foreground">Checking…</span>}
      </div>
      <ol className="divide-y divide-border px-4">
        {actions.map((a, i) => (
          <ActionForm
            key={a.id ?? i}
            action={a}
            index={i}
            choices={choices.data}
            errors={errorsFor.get(a.id ?? `A${i + 1}`) ?? {}}
            onChange={next => setActions(list => list.map((x, j) => (j === i ? next : x)))}
            onRemove={() => setActions(list => list.filter((_, j) => j !== i))}
          />
        ))}
      </ol>
      {orphanErrors.length ? <p className="px-4 pb-2 text-[12px] text-danger">{orphanErrors.map(e => e.message).join(" ")}</p> : null}
      <footer className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-2.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" data-testid="add-action"><PlusIcon /> Add action</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {ADDABLE.map(t => <DropdownMenuItem key={t} onSelect={() => add(t)}>{ADD_LABEL[t]}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="flex-1 text-[12px] text-muted-foreground">{checking ? "Checking…" : hasErrors ? `${live?.errors.length ?? 0} to fix` : "All actions check out"}</span>
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" onClick={save} disabled={hasErrors || checking || saving} data-testid="save-edit">{saving ? "Saving…" : "Save"}</Button>
      </footer>
    </div>
  );
}

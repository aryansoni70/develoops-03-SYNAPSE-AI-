"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2Icon, ChevronDownIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { invalidateOperational } from "@/features/data/api/entities.api";
import { messageOf } from "@/lib/api/api-error";
import { cn } from "@/lib/utils/cn";
import { commitCsv, importKeys, previewCsv, type ImportPreview } from "../api/import.api";

const SKIP = "";

function cell(v: string | number | boolean | null | undefined): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return String(v);
}

/**
 * Review an uploaded CSV: pick what it contains, match each column to a field, see the first rows
 * and the rows that will be skipped, then import. Used by Data → Import and by the chat card.
 */
export function ImportReview({ importId, compact = false, onCommitted }: { importId: string; compact?: boolean; onCommitted?: () => void }) {
  const qc = useQueryClient();
  const [override, setOverride] = useState<{ target: string | null; mapping: Record<string, string> | null }>({ target: null, mapping: null });
  const [showMapping, setShowMapping] = useState(!compact);
  const [showErrors, setShowErrors] = useState(false);

  const query = useQuery({
    queryKey: importKeys.preview(importId, override.target, override.mapping),
    queryFn: () => previewCsv({ importId, target: override.target, mapping: override.mapping }),
    placeholderData: keepPreviousData,
  });
  const commit = useMutation({
    mutationFn: (p: ImportPreview) => commitCsv({ importId, target: p.target!, mapping: p.mapping }),
    onSuccess: async result => {
      toast.success(`Imported ${result.inserted + result.updated} rows`, { description: `${result.inserted} new, ${result.updated} updated${result.failed ? `, ${result.failed} skipped` : ""}.` });
      await Promise.all([invalidateOperational(qc), qc.invalidateQueries({ queryKey: importKeys.all }), qc.invalidateQueries({ queryKey: ["chat"] })]);
      onCommitted?.();
    },
    onError: error => toast.error("Could not import", { description: messageOf(error) }),
  });

  if (query.isPending) return <div className="space-y-2"><Skeleton className="h-8 w-48" /><Skeleton className="h-32 w-full" /></div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} title="Could not read this file" />;
  const p = query.data;
  const done = p.status === "committed";

  const setTarget = (target: string) => setOverride({ target, mapping: null });
  const setField = (header: string, field: string) => {
    const next = { ...p.mapping };
    for (const [h, f] of Object.entries(next)) if (f === field && h !== header && field) delete next[h]; // one column per field
    if (field === SKIP) delete next[header];
    else next[header] = field;
    setOverride({ target: p.target, mapping: next });
  };

  if (done) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-success/40 bg-success-soft/40 px-4 py-3 text-[13.5px]" data-testid="import-done" data-import-status="committed">
        <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <div>
          <p className="font-medium">Imported {p.filename}</p>
          <p className="text-muted-foreground">{p.rowsFailed ? `${p.rowsFailed} rows were skipped.` : "Every row was imported."} {p.targetLabel} · {p.rowCount} rows in the file.</p>
        </div>
      </div>
    );
  }

  const canImport = !p.problems.length && p.rowsOk > 0 && !commit.isPending && !query.isPlaceholderData;
  const shownErrors = showErrors || !compact ? p.errors : p.errors.slice(0, 3);

  return (
    <div className="space-y-4 text-[13.5px]" data-testid="import-review" data-import-status={p.status} data-import-target={p.target ?? ""}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-medium">{p.filename}</span>
        <span className="text-muted-foreground">{p.rowCount} rows</span>
        <span className="text-muted-foreground">·</span>
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">This file is</span>
          <Select value={p.target ?? ""} onValueChange={setTarget} options={p.targets.map(t => ({ value: t.value, label: t.label }))} placeholder="Choose…" aria-label="What this file contains" size="sm" className="w-44" />
        </label>
        {p.target ? (
          <span className="flex gap-1.5">
            <Badge variant="accent">{p.newCount} new</Badge>
            {p.updateCount ? <Badge variant="neutral">{p.updateCount} updated</Badge> : null}
            {p.rowsFailed ? <Badge variant="warning">{p.rowsFailed} skipped</Badge> : null}
          </span>
        ) : null}
      </div>

      {p.problems.length ? (
        <ul className="space-y-1 rounded-lg border border-warning/40 bg-warning-soft/40 px-3 py-2 text-warning" data-testid="import-problems">
          {p.problems.map(x => <li key={x} className="flex gap-2"><TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden />{x}</li>)}
        </ul>
      ) : null}

      {p.target ? (
        <section>
          <button type="button" className="flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground hover:text-foreground" onClick={() => setShowMapping(v => !v)} aria-expanded={showMapping}>
            <ChevronDownIcon className={cn("size-3.5 transition-transform", !showMapping && "-rotate-90")} aria-hidden /> Column mapping ({Object.keys(p.mapping).length} of {p.headers.length} columns used)
          </button>
          {showMapping ? (
            <div className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2" data-testid="import-mapping">
              {p.headers.map(h => (
                <div key={h} className="flex items-center gap-2" data-header={h}>
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={h}>{h}</span>
                  <span className="text-muted-foreground" aria-hidden>→</span>
                  <Select
                    value={p.mapping[h] ?? SKIP}
                    onValueChange={v => setField(h, v)}
                    options={[{ value: SKIP, label: "Don’t import" }, ...p.fields.map(f => ({ value: f.key, label: `${f.label}${f.required ? " *" : ""}` }))]}
                    aria-label={`Field for column ${h}`}
                    size="sm"
                    className="w-44"
                  />
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {p.previewRows.length ? (
        <section className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-[12.5px]" data-testid="import-preview-table">
            <thead className="border-b border-border bg-panel">
              <tr>
                <th className="px-2.5 py-1.5 text-left font-medium text-muted-foreground">Line</th>
                {p.previewColumns.map(c => <th key={c.key} className="px-2.5 py-1.5 text-left font-medium text-muted-foreground">{c.label}</th>)}
                <th className="px-2.5 py-1.5 text-left font-medium text-muted-foreground" />
              </tr>
            </thead>
            <tbody>
              {p.previewRows.map(r => (
                <tr key={r.line} className="border-b border-border/60 last:border-0">
                  <td className="px-2.5 py-1.5 tabular-nums text-muted-foreground">{r.line}</td>
                  {p.previewColumns.map(c => <td key={c.key} className="px-2.5 py-1.5 whitespace-nowrap">{cell(r.values[c.key])}</td>)}
                  <td className="px-2.5 py-1.5"><Badge variant={r.isNew ? "accent" : "neutral"}>{r.isNew ? "new" : "update"}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {p.errors.length ? (
        <section data-testid="import-errors">
          <p className="mb-1 text-[12.5px] font-medium text-warning">{p.rowsFailed} {p.rowsFailed === 1 ? "row" : "rows"} will be skipped</p>
          <ul className="space-y-0.5 text-[12.5px] text-muted-foreground">
            {shownErrors.map((e, i) => <li key={`${e.line}-${i}`}>Line {e.line}{e.field ? ` · ${e.field}` : ""}: {e.message}</li>)}
          </ul>
          {compact && p.errors.length > 3 ? (
            <button type="button" className="mt-1 text-[12.5px] text-primary hover:underline" onClick={() => setShowErrors(v => !v)}>{showErrors ? "Show fewer" : `Show all ${p.errors.length}${p.rowsFailed > p.errors.length ? "+" : ""}`}</button>
          ) : null}
        </section>
      ) : null}

      <div className="flex items-center justify-end gap-3">
        {p.target && !p.problems.length && p.rowsOk === 0 ? <span className="text-[12.5px] text-muted-foreground">None of the rows can be imported yet.</span> : null}
        <Button onClick={() => commit.mutate(p)} disabled={!canImport} data-testid="import-commit">
          {commit.isPending ? "Importing…" : `Import ${p.rowsOk} ${p.rowsOk === 1 ? "row" : "rows"}`}
        </Button>
      </div>
    </div>
  );
}

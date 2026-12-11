"use client";

import { useQuery } from "@tanstack/react-query";
import { timeLabel } from "@sto/shared/browser";
import { ArrowDownIcon, ArrowUpIcon, SearchIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { EditableCell } from "@/features/brief/components/editable-cell";
import { entityQueries, usePatchEntity, type EntityName } from "../api/entities.api";
import { cn } from "@/lib/utils/cn";

type Row = Record<string, unknown>;

export interface Column {
  key: string;
  label: string;
  edit?: "number" | "datetime" | "boolean" | { options: string[] };
  align?: "right";
  format?: (value: unknown, row: Row) => React.ReactNode;
}

const TH = "px-3 py-2 text-left text-[12px] font-medium text-muted-foreground whitespace-nowrap";
const TD = "px-3 py-1.5 whitespace-nowrap align-middle";

function show(value: unknown): React.ReactNode {
  if (value === null || value === undefined || value === "") return <span className="text-muted-foreground">—</span>;
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return timeLabel(value);
  return String(value);
}

/** A data tab: search, sort by column, inline edit of the fields the demo changes. */
export function EntityTable({ name, columns, rowId, canEdit }: { name: EntityName; columns: Column[]; rowId: (row: Row) => string; canEdit: boolean }) {
  const query = useQuery(entityQueries.list<Row>(name));
  const patch = usePatchEntity(name);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);

  const rows = useMemo(() => {
    let list = query.data ?? [];
    const q = search.trim().toLowerCase();
    if (q) list = list.filter(r => Object.values(r).some(v => String(v ?? "").toLowerCase().includes(q)));
    if (sort) {
      list = [...list].sort((a, b) => {
        const x = a[sort.key];
        const y = b[sort.key];
        if (typeof x === "number" && typeof y === "number") return (x - y) * sort.dir;
        return String(x ?? "").localeCompare(String(y ?? "")) * sort.dir;
      });
    }
    return list;
  }, [query.data, search, sort]);

  const save = (row: Row, key: string, value: unknown, label: string) =>
    patch.mutateAsync({ id: rowId(row), patch: { [key]: value }, label });

  return (
    <div className="space-y-3">
      <div className="relative w-full max-w-xs">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input aria-label={`Search ${name}`} placeholder="Search" value={search} onChange={e => setSearch(e.target.value)} className="h-8 pl-8 text-[13px]" />
      </div>
      {query.isPending ? (
        <div className="space-y-2">{[0, 1, 2, 3, 4].map(i => <Skeleton key={i} className="h-9" />)}</div>
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => query.refetch()} />
      ) : !rows.length ? (
        <EmptyState title={search ? "No rows match" : "No rows yet"} description={search ? "Try another search." : "Import a CSV to add rows."} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full border-collapse text-[13px]" data-testid={`table-${name}`}>
            <thead className="border-b border-border bg-panel">
              <tr>
                {columns.map(c => (
                  <th key={c.key} className={cn(TH, c.align === "right" && "text-right")} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                    <button type="button" className="inline-flex items-center gap-1 hover:text-foreground"
                      onClick={() => setSort(s => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}>
                      {c.label}
                      {sort?.key === c.key ? (sort.dir === 1 ? <ArrowUpIcon className="size-3" /> : <ArrowDownIcon className="size-3" />) : null}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(row => {
                const id = rowId(row);
                return (
                  <tr key={id} className="border-b border-border/60 last:border-0 hover:bg-panel/60">
                    {columns.map(c => {
                      const value = row[c.key];
                      const label = `${c.label} for ${id}`;
                      let cell: React.ReactNode = c.format ? c.format(value, row) : show(value);
                      if (c.edit === "number") cell = <EditableCell label={label} type="number" min={0} value={Number(value ?? 0)} disabled={!canEdit} onSave={v => save(row, c.key, Number(v), `${id} ${c.label.toLowerCase()} → ${v}`)} />;
                      else if (c.edit === "datetime") cell = <EditableCell label={label} type="datetime-local" value={String(value ?? "")} display={show(value)} disabled={!canEdit} onSave={v => save(row, c.key, v, `${id} ${c.label.toLowerCase()} → ${timeLabel(v)}`)} />;
                      else if (c.edit === "boolean") cell = <Switch aria-label={label} checked={Boolean(value)} disabled={!canEdit} onCheckedChange={v => void save(row, c.key, v, `${id} ${c.label.toLowerCase()} → ${v ? "yes" : "no"}`).catch(() => undefined)} />;
                      else if (c.edit && typeof c.edit === "object") {
                        cell = <Select size="sm" aria-label={label} className="w-32" disabled={!canEdit} value={String(value ?? "")} options={c.edit.options.map(o => ({ value: o, label: o.replace(/_/g, " ") }))}
                          onValueChange={v => void save(row, c.key, v, `${id} ${c.label.toLowerCase()} → ${v}`).catch(() => undefined)} />;
                      }
                      return <td key={c.key} className={cn(TD, c.align === "right" && "text-right tabular-nums")}>{cell}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

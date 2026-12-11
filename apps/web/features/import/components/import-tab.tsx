"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheetIcon, UploadIcon } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { useEmployee } from "@/features/session/session-context";
import { messageOf } from "@/lib/api/api-error";
import { importKeys, importQueries, uploadCsv } from "../api/import.api";
import { ImportDataDialog } from "./import-data-dialog";
import { ImportReview } from "./import-review";

/** Data → Import: upload a CSV, review the column mapping and the first rows, import. `?importId=` reopens an upload. */
export function ImportTab() {
  const role = useEmployee().role;
  const qc = useQueryClient();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const importId = params.get("importId");
  const history = useQuery(importQueries.list());

  if (role !== "manager" && role !== "purchasing") return <p className="text-[13.5px] text-muted-foreground">Only the manager and purchasing can import data.</p>;

  const open = (id: string | null) => {
    const next = new URLSearchParams(params.toString());
    next.set("tab", "import");
    if (id) next.set("importId", id);
    else next.delete("importId");
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  async function choose(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const upload = await uploadCsv({ filename: file.name, content: await file.text() });
      await qc.invalidateQueries({ queryKey: importKeys.list() });
      open(upload.importId);
    } catch (error) {
      toast.error("Could not read that file", { description: messageOf(error) });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="space-y-6" data-testid="import-tab">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-border bg-panel px-4 py-4">
        <FileSpreadsheetIcon className="size-5 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-medium">Import a CSV</p>
          <p className="text-[12.5px] text-muted-foreground">Customers, orders, inventory, suppliers, supplier products or employees. Up to 5 MB. Columns are matched by name; you can change any of them before importing.</p>
        </div>
        <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" aria-label="CSV file" data-testid="import-file" onChange={e => void choose(e.target.files?.[0])} />
        <Button onClick={() => input.current?.click()} disabled={busy} variant="outline"><UploadIcon /> {busy ? "Reading…" : "Choose file"}</Button>
      </div>

      {importId ? (
        <div className="rounded-xl border border-border p-4">
          <ImportReview key={importId} importId={importId} onCommitted={() => void qc.invalidateQueries({ queryKey: importKeys.list() })} />
        </div>
      ) : null}

      <section>
        <h2 className="mb-2 text-[13px] font-medium text-muted-foreground">Recent imports</h2>
        {history.isPending ? <Skeleton className="h-16 w-full" /> : history.isError ? <ErrorState error={history.error} onRetry={() => history.refetch()} /> : !history.data.length ? (
          <p className="text-[13px] text-muted-foreground">Nothing imported yet.</p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border" data-testid="import-history">
            {history.data.map(h => (
              <li key={h.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-[13px] hover:bg-surface-hover">
                <button type="button" className="min-w-0 flex-1 cursor-pointer truncate text-left font-medium hover:underline" onClick={() => setViewing(h.id)} data-testid="import-history-open">{h.filename}</button>
                <span className="text-muted-foreground">{h.target ? h.target.replace(/_/g, " ") : "—"}</span>
                <Badge variant={h.status === "committed" ? "success" : "neutral"}>{h.status === "committed" ? `${h.rowsOk} imported${h.rowsFailed ? `, ${h.rowsFailed} skipped` : ""}` : h.status}</Badge>
                <RelativeTime value={h.createdAt} className="text-[12px] text-muted-foreground" />
                {h.status !== "committed" ? <Button size="xs" variant="ghost" onClick={() => open(h.id)}>Review</Button> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <ImportDataDialog importId={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

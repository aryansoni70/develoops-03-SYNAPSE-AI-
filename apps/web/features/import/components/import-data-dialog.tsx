"use client";

import { useQuery } from "@tanstack/react-query";
import { ErrorState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { importDataQuery } from "../api/import.api";

/** Popup on Data → Import: the rows of one uploaded file, with the skipped rows marked. */
export function ImportDataDialog({ importId, onClose }: { importId: string | null; onClose: () => void }) {
  return (
    <Dialog open={importId !== null} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-4xl" aria-describedby={undefined}>
        {importId ? <Body importId={importId} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Body({ importId }: { importId: string }) {
  const q = useQuery(importDataQuery(importId));
  if (q.isPending) return <><DialogHeader><DialogTitle>Import</DialogTitle></DialogHeader><DialogBody><Skeleton className="h-40 w-full" /></DialogBody></>;
  if (q.isError) return <><DialogHeader><DialogTitle>Import</DialogTitle></DialogHeader><DialogBody><ErrorState error={q.error} onRetry={() => q.refetch()} /></DialogBody></>;
  const d = q.data;
  return (
    <>
      <DialogHeader>
        <DialogTitle>{d.filename}</DialogTitle>
        <DialogDescription>
          {d.targetLabel ?? "Not chosen yet"} · {d.rowCount} rows in the file
          {d.status === "committed" ? ` · ${d.rowsOk} imported${d.rowsFailed ? `, ${d.rowsFailed} skipped` : ""}` : ` · ${d.status}`}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        {!d.available ? (
          <p className="text-[13px] text-muted-foreground" data-testid="import-data-missing">The file contents were not kept for this import, so the rows cannot be shown. Import the file again to see its data here.</p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full border-collapse text-[12.5px]" data-testid="import-data-table">
                <thead className="border-b border-border bg-panel">
                  <tr>
                    <th className="px-2.5 py-1.5 text-left font-medium text-muted-foreground">Line</th>
                    {d.headers.map(h => <th key={h} className="px-2.5 py-1.5 text-left font-medium whitespace-nowrap text-muted-foreground">{h}</th>)}
                    <th className="px-2.5 py-1.5" />
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map(r => (
                    <tr key={r.line} className="border-b border-border/60 last:border-0" data-skipped={r.skipped ? "true" : undefined}>
                      <td className="px-2.5 py-1.5 tabular-nums text-muted-foreground">{r.line}</td>
                      {d.headers.map(h => <td key={h} className="px-2.5 py-1.5 whitespace-nowrap">{r.cells[h] || "—"}</td>)}
                      <td className="px-2.5 py-1.5 whitespace-nowrap">{r.skipped ? <Badge variant="warning" title={r.skipped}>skipped: {r.skipped}</Badge> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {d.truncated ? <p className="mt-2 text-[12.5px] text-muted-foreground">Showing the first {d.rows.length} of {d.rowCount} rows.</p> : null}
          </>
        )}
      </DialogBody>
    </>
  );
}

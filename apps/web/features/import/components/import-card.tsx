"use client";

import { FileSpreadsheetIcon } from "lucide-react";
import Link from "next/link";
import { ImportReview } from "./import-review";

/** The mapping the agent proposed, shown as a card in the chat; the person confirms it here. */
export function ImportCard({ importId }: { importId: string }) {
  return (
    <div className="rounded-xl border border-border bg-background" data-testid="import-card" data-import-id={importId}>
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 text-[13px] font-medium">
        <FileSpreadsheetIcon className="size-4 text-muted-foreground" aria-hidden /> Import preview
        <Link href={`/data?tab=import&importId=${importId}`} className="ml-auto text-[12px] font-normal text-primary hover:underline">Open in Data</Link>
      </div>
      <div className="px-4 py-3">
        <ImportReview importId={importId} compact />
      </div>
    </div>
  );
}

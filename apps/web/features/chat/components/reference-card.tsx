"use client";

/*
 * nao's story reference card (thumbnail, title, meta, ↗) for a brief or chart the agent made.
 * After getnao/nao apps/frontend story reference card @ 8cab258… · Copyright 2025 nao Labs ·
 * Apache-2.0 · see /licenses/NAO-APACHE-2.0.txt
 */
import { ArrowUpRightIcon } from "lucide-react";
import { cn } from "@/lib/utils/cn";

/** A tiny, decorative brief preview: a title bar, KPI blocks and a bar chart, tilted like nao's. */
function Thumbnail() {
  return (
    <span aria-hidden className="relative block h-12 w-16 shrink-0 overflow-hidden rounded-md border border-border bg-background">
      <span className="absolute top-1.5 left-1.5 h-1 w-8 rounded-full bg-foreground/20" />
      <span className="absolute top-3.5 left-1.5 flex gap-1">
        <span className="h-2 w-3 rounded-[2px] bg-muted" />
        <span className="h-2 w-3 rounded-[2px] bg-muted" />
        <span className="h-2 w-3 rounded-[2px] bg-muted" />
      </span>
      <span className="absolute bottom-1.5 left-1.5 flex items-end gap-[3px]">
        {[6, 9, 4, 3, 8, 11].map((h, i) => (
          <span key={i} className={cn("w-1.5 rounded-t-[1px]", i === 2 || i === 3 ? "bg-destructive/70" : "bg-[var(--chart-1)]")} style={{ height: h }} />
        ))}
      </span>
    </span>
  );
}

export function ReferenceCard({ title, meta, onOpen, active }: { title: string; meta: string; onOpen: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="reference-card"
      className={cn(
        "flex w-full min-w-0 items-center gap-4 rounded-lg border border-border bg-panel px-3 py-2.5 text-left transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring",
        active && "border-primary/50",
      )}
    >
      <Thumbnail />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{meta}</span>
      </span>
      <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
}

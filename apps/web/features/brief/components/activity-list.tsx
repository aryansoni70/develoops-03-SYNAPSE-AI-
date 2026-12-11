"use client";

import { useQuery } from "@tanstack/react-query";
import { ActivityIcon, ClipboardListIcon } from "lucide-react";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { boardQueries } from "../api/board.api";

const STATUS_VARIANT: Record<string, "neutral" | "accent" | "success" | "warning" | "danger"> = {
  sent: "neutral", acknowledged: "accent", in_progress: "warning", done: "success", blocked: "danger", cancelled: "neutral",
};

/** Activity tab: decisions, edits and tasks, newest first. */
export function ActivityList() {
  const query = useQuery(boardQueries.activity());
  if (query.isPending) return <div className="space-y-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-10" />)}</div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!query.data.length) return <EmptyState icon={ActivityIcon} title="No activity yet" description="Edits, decisions and tasks show up here." />;
  return (
    <ol className="divide-y divide-border/70" data-testid="activity-list">
      {query.data.map(item => (
        <li key={item.id} className="flex items-start gap-3 py-2.5 text-[13px]">
          <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-panel text-muted-foreground">
            {item.kind === "task" ? <ClipboardListIcon className="size-3.5" aria-hidden /> : <ActivityIcon className="size-3.5" aria-hidden />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="leading-snug"><span className="font-medium">{item.actorName}</span> {item.kind === "task" ? <>· task {item.text}</> : item.text}</p>
            <RelativeTime value={item.at} className="text-[12px] text-muted-foreground" />
          </div>
          {item.status ? <Badge variant={STATUS_VARIANT[item.status] ?? "neutral"} className="capitalize">{item.status.replace("_", " ")}</Badge> : null}
        </li>
      ))}
    </ol>
  );
}

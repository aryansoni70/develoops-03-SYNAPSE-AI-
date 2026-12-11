"use client";

import { useQuery } from "@tanstack/react-query";
import { timeLabel } from "@sto/shared/browser";
import { ArrowUpRightIcon, FileBarChart2Icon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { disruptionQueries } from "@/features/disruptions/api/disruptions.api";
import { useEmployee } from "@/features/session/session-context";
import { useAppUi } from "@/stores/app-ui.store";

/** `/briefs`: nao's Stories list — one brief per disruption plus the live stock brief. */
export function BriefsList() {
  const query = useQuery(disruptionQueries.list());
  const role = useEmployee().role;
  const canRecord = role === "manager" || role === "purchasing";
  return (
    <div className="space-y-4">
      {canRecord ? (
        <div className="flex justify-end">
          <Button size="sm" onClick={() => useAppUi.getState().setRecordDisruptionOpen(true)}><PlusIcon /> Record disruption</Button>
        </div>
      ) : null}
      <Link href="/?brief=board" className="group flex items-center gap-3 rounded-xl border border-border px-4 py-3 transition-colors hover:border-input hover:bg-panel">
        <FileBarChart2Icon className="size-4 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium">Stock and promises</div>
          <div className="text-[12px] text-muted-foreground">Live brief on current data</div>
        </div>
        <ArrowUpRightIcon className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </Link>
      {query.isPending ? <div className="space-y-2">{[0, 1].map(i => <Skeleton key={i} className="h-16" />)}</div>
        : query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} />
        : !query.data.length ? <EmptyState icon={FileBarChart2Icon} title="No disruption briefs yet" description="Recording a disruption creates its brief." />
        : (
          <ul className="space-y-2" data-testid="briefs-list">
            {query.data.map(d => (
              <li key={d.id}>
                <Link href={`/?brief=${d.id}${d.conversationId ? `&c=${d.conversationId}` : ""}`} className="group flex items-center gap-3 rounded-xl border border-border px-4 py-3 transition-colors hover:border-input hover:bg-panel">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[14px] font-medium">
                      <span className="truncate">{d.title}</span>
                      <Badge variant={d.status === "active" ? "danger" : "neutral"}>{d.status}</Badge>
                    </div>
                    <div className="text-[12px] text-muted-foreground">
                      {timeLabel(d.startsAt)} – {timeLabel(d.endsAt)} · {d.effects} change{d.effects === 1 ? "" : "s"} · recorded <RelativeTime value={d.createdAt} />
                    </div>
                  </div>
                  <ArrowUpRightIcon className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}

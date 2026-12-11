"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { BellIcon, ChevronDownIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { useEmployee } from "@/features/session/session-context";
import { TaskActions, TaskStatusBadge } from "@/features/tasks/task-actions";
import { cn } from "@/lib/utils/cn";
import { markNotificationRead, notificationQueries, type NotificationItem } from "../api/notifications.api";

/** Inbox: unread first; opening an item marks it read; task items expand to the full message. */
export function InboxList() {
  const employee = useEmployee();
  const qc = useQueryClient();
  const query = useQuery(notificationQueries.list());
  const taskParam = useSearchParams().get("task");
  const [openId, setOpenId] = useState<string | null>(null);

  const items = useMemo(() => {
    const list = query.data ?? [];
    return [...list.filter(n => !n.readAt), ...list.filter(n => n.readAt)];
  }, [query.data]);

  const open = (n: NotificationItem) => {
    setOpenId(id => (id === n.id ? null : n.id));
    if (!n.readAt) {
      void markNotificationRead(n.id).then(() => qc.invalidateQueries({ queryKey: ["notifications"] })).catch(() => undefined);
    }
  };

  // /inbox?task=T-004 (the email link) opens that task's newest item.
  useEffect(() => {
    if (!taskParam || openId || !query.data) return;
    const hit = query.data.find(n => n.taskId === taskParam);
    if (hit) open(hit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskParam, query.data]);

  if (query.isPending) return <div className="space-y-2">{[0, 1, 2].map(i => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (!items.length) return <EmptyState icon={BellIcon} title="Nothing here yet" description="Tasks assigned to you and updates on your tasks show up here." />;

  return (
    <ul className="space-y-2" data-testid="inbox-list">
      {items.map(n => {
        const expanded = openId === n.id;
        const mine = n.task && n.task.assigneeId === employee.id;
        return (
          <li key={n.id} className={cn("rounded-xl border border-border bg-background", !n.readAt && "border-primary/40 bg-accent-soft/30")} data-testid="inbox-item" data-task-id={n.taskId ?? undefined} data-unread={!n.readAt}>
            <button type="button" onClick={() => open(n)} aria-expanded={expanded} className="flex w-full items-start gap-3 px-4 py-3 text-left">
              {!n.readAt ? <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : <span className="mt-1.5 size-2 shrink-0" />}
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] font-medium">{n.title}</span>
                  {n.task ? <TaskStatusBadge status={n.task.status} /> : null}
                </span>
                {!expanded ? <span className="mt-0.5 line-clamp-1 block text-[13px] text-muted-foreground">{n.body}</span> : null}
              </span>
              <RelativeTime value={n.createdAt} className="shrink-0 text-[12px] text-muted-foreground" />
              <ChevronDownIcon className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} aria-hidden />
            </button>
            {expanded ? (
              <div className="space-y-3 border-t border-border px-4 py-3 pl-9">
                {n.task ? (
                  <>
                    <pre className="whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed" data-testid="task-message">{n.task.instructions}</pre>
                    {n.task.blockedReason ? <p className="text-[13px] text-danger">Can&apos;t do it: &ldquo;{n.task.blockedReason}&rdquo;</p> : null}
                    {mine ? <TaskActions task={n.task} /> : null}
                  </>
                ) : <p className="text-[13.5px]">{n.body}</p>}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardListIcon, EllipsisIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { recommendationQueries } from "@/features/recommendations/api/recommendations.api";
import { ROLE_LABEL } from "@/features/recommendations/recommendation-card";
import { messageOf } from "@/lib/api/api-error";
import { patchTask, taskQueries, type TaskView } from "./api/tasks.api";
import { TASK_STATUS_LABEL } from "./task-actions";

const COLUMNS = ["sent", "acknowledged", "in_progress", "done", "blocked"] as const;

function TaskCard({ task }: { task: TaskView }) {
  const qc = useQueryClient();
  const choices = useQuery({ ...recommendationQueries.choices(), enabled: false });
  const [busy, setBusy] = useState(false);
  const open = task.status !== "done" && task.status !== "cancelled";
  const run = async (body: Parameters<typeof patchTask>[1]) => {
    setBusy(true);
    try {
      const t = await patchTask(task.id, body);
      toast.success(`${t.id} · ${t.statusLabel}${body.action === "reassign" ? ` → ${t.assigneeName}` : ""}`);
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      void qc.invalidateQueries({ queryKey: ["recommendations"] });
    } catch (e) {
      toast.error(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const people = (choices.data?.employees ?? []).filter(e => e.onShift && e.id !== task.assigneeId && (choices.data?.actionRoles[task.kind as keyof typeof choices.data.actionRoles] ?? []).includes(e.role));
  return (
    <li className="space-y-1.5 rounded-xl border border-border bg-background p-3 text-[13px]" data-testid="task-card" data-task-id={task.id} data-status={task.status}>
      <div className="flex items-start justify-between gap-2">
        <span className="font-medium leading-snug">{task.id} · {task.title}</span>
        {open ? (
          <DropdownMenu onOpenChange={o => { if (o) void choices.refetch(); }}>
            <DropdownMenuTrigger asChild>
              <Button size="icon-sm" variant="ghost" aria-label={`Manage ${task.id}`} disabled={busy}><EllipsisIcon /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Reassign to</DropdownMenuLabel>
              {people.length ? people.map(p => (
                <DropdownMenuItem key={p.id} onSelect={() => run({ action: "reassign", assigneeId: p.id })}>{p.name} ({ROLE_LABEL[p.role] ?? p.role})</DropdownMenuItem>
              )) : <DropdownMenuItem disabled>{choices.isFetching ? "Loading…" : "No one else on shift"}</DropdownMenuItem>}
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="danger" onSelect={() => run({ action: "cancel" })}>Cancel task</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <div className="text-muted-foreground">{task.assigneeName} ({ROLE_LABEL[task.assigneeRole ?? ""] ?? task.assigneeRole}){task.dueAt ? ` · due ${task.dueAt.replace("T", " ")}` : ""}</div>
      {task.orderIds.length ? <div className="text-muted-foreground">For {task.orderIds.join(", ")}</div> : null}
      {task.blockedReason ? <p className="text-danger">&ldquo;{task.blockedReason}&rdquo;</p> : null}
      <div className="text-[12px] text-muted-foreground">Updated <RelativeTime value={task.updatedAt} /></div>
    </li>
  );
}

/** Tasks board (docs/02 screen 3): Sent · Acknowledged · In progress · Done · Blocked. */
export function TaskBoard() {
  const query = useQuery(taskQueries.list());
  if (query.isPending) return <div className="grid gap-3 md:grid-cols-5">{COLUMNS.map(c => <Skeleton key={c} className="h-40 rounded-xl" />)}</div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const tasks = query.data;
  if (!tasks.length) return <EmptyState icon={ClipboardListIcon} title="No tasks yet" description="Approving a plan card sends its actions here as tasks." />;
  const cancelled = tasks.filter(t => t.status === "cancelled");
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-5" data-testid="task-board">
        {COLUMNS.map(col => {
          const list = tasks.filter(t => t.status === col);
          return (
            <section key={col} className="min-w-0 rounded-xl bg-panel p-2.5" data-column={col}>
              <h2 className="mb-2 flex items-center justify-between px-1 text-[12.5px] font-medium text-muted-foreground">
                {TASK_STATUS_LABEL[col]}<span className="tabular-nums">{list.length}</span>
              </h2>
              <ul className="space-y-2">{list.map(t => <TaskCard key={t.id} task={t} />)}</ul>
            </section>
          );
        })}
      </div>
      {cancelled.length ? <p className="text-[12.5px] text-muted-foreground">Cancelled: {cancelled.map(t => t.id).join(", ")}</p> : null}
    </div>
  );
}

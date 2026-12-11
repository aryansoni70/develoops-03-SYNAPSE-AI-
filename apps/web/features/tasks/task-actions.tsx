"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { messageOf } from "@/lib/api/api-error";
import { patchTask, type TaskTransition } from "./api/tasks.api";

export const TASK_STATUS_LABEL: Record<string, string> = { sent: "Sent", acknowledged: "Acknowledged", in_progress: "In progress", done: "Done", blocked: "Can't do it", cancelled: "Cancelled" };
export const TASK_STATUS_BADGE: Record<string, BadgeVariant> = { sent: "accent", acknowledged: "accent", in_progress: "warning", done: "success", blocked: "danger", cancelled: "neutral" };

export function TaskStatusBadge({ status }: { status: string }) {
  return <Badge variant={TASK_STATUS_BADGE[status] ?? "neutral"} data-testid="task-badge" data-status={status}>{TASK_STATUS_LABEL[status] ?? status}</Badge>;
}

const NEXT: Record<string, { action: TaskTransition; label: string }[]> = {
  sent: [{ action: "acknowledge", label: "Acknowledge" }, { action: "start", label: "Start" }],
  acknowledged: [{ action: "start", label: "Start" }, { action: "done", label: "Done" }],
  in_progress: [{ action: "done", label: "Done" }],
};

/** The assignee's buttons: Acknowledge · Start · Done · Can't do it (with a reason). */
export function TaskActions({ task, onChanged }: { task: { id: string; status: string }; onChanged?: () => void }) {
  const qc = useQueryClient();
  const [blocking, setBlocking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async (action: TaskTransition, extra: { reason?: string } = {}) => {
    setBusy(true);
    try {
      const t = await patchTask(task.id, { action, ...extra });
      toast.success(`${t.id} · ${t.statusLabel}`);
      setBlocking(false);
      setReason("");
      void qc.invalidateQueries({ queryKey: ["notifications"] });
      void qc.invalidateQueries({ queryKey: ["tasks"] });
      void qc.invalidateQueries({ queryKey: ["recommendations"] });
      onChanged?.();
    } catch (e) {
      toast.error(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const next = NEXT[task.status] ?? [];
  if (!next.length) return null;
  return (
    <div className="space-y-2" data-testid="task-actions">
      <div className="flex flex-wrap gap-2">
        {next.map((n, i) => (
          <Button key={n.action} size="sm" variant={i === 0 ? "primary" : "outline"} onClick={() => run(n.action)} disabled={busy} data-testid={`task-${n.action}`}>{n.label}</Button>
        ))}
        <Button size="sm" variant="ghost" onClick={() => setBlocking(v => !v)} disabled={busy} data-testid="task-block">Can&apos;t do it</Button>
      </div>
      {blocking ? (
        <div className="space-y-2">
          <Textarea rows={2} value={reason} onChange={e => setReason(e.target.value)} maxLength={500} autoFocus placeholder="What is stopping you? The manager and the planner will see this." aria-label="Reason" data-testid="block-reason" />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setBlocking(false)}>Cancel</Button>
            <Button size="sm" variant="danger" onClick={() => run("block", { reason: reason.trim() })} disabled={!reason.trim() || busy} data-testid="confirm-block">Send</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

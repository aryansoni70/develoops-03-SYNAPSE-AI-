"use client";

import { useQuery } from "@tanstack/react-query";
import { ActivityIcon, BanIcon, BrainIcon, CircleAlertIcon, MessageSquareTextIcon, ThumbsDownIcon, ThumbsUpIcon, WrenchIcon, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Badge, type BadgeVariant } from "@/components/ui/badge";
import { RelativeTime } from "@/components/ui/relative-time";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { runsQueries, type RunEvent, type RunItem } from "./runs.api";

const STATUS: Record<string, { label: string; variant: BadgeVariant }> = {
  ok: { label: "Completed", variant: "success" },
  error: { label: "Failed", variant: "danger" },
  stopped: { label: "Stopped", variant: "warning" },
};

const TRIGGERS: Record<string, string> = {
  chat: "Chat message",
  "disruption.recorded": "Disruption recorded",
  "data.changed": "Data changed",
  "task.blocked": "Task blocked",
  replay: "Replay",
};

const EVENT_LABEL: Record<string, string> = {
  "turn.accepted": "Message received",
  "context.snapshot": "Context gathered",
  "model_call.finished": "Model step",
  "tool.proposed": "Tool proposed",
  "tool.started": "Tool started",
  "tool.finished": "Tool finished",
  "fallback.started": "Switched to fallback model",
  "stream.first_text": "First words shown",
};

function eventIcon(e: RunEvent): LucideIcon {
  if (e.status === "failed") return CircleAlertIcon;
  if (e.status === "blocked") return BanIcon;
  if (e.kind.startsWith("tool.")) return WrenchIcon;
  if (e.kind === "model_call.finished") return BrainIcon;
  if (e.kind === "stream.first_text") return MessageSquareTextIcon;
  return ActivityIcon;
}

const ms = (v: number | null) => (v === null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${v} ms`);
const usd = (v: number | null) => (v === null ? "—" : v < 0.01 ? `$${v.toFixed(4)}` : `$${v.toFixed(3)}`);

function RunCard({ run }: { run: RunItem }) {
  const status = STATUS[run.status] ?? { label: run.status, variant: "neutral" as const };
  const tools = run.events.filter(e => e.kind === "tool.finished").length;
  const firstText = run.events.find(e => e.kind === "stream.first_text")?.atMs ?? null;
  return (
    <li className="rounded-xl border border-border bg-background p-4" data-testid="run-card" data-status={run.status} data-trigger={run.trigger}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium">{run.conversationTitle ?? "Untitled chat"}</p>
          <p className="text-[12px] text-muted-foreground">
            {TRIGGERS[run.trigger] ?? run.trigger} · {run.employeeName ?? "system"} · <RelativeTime value={run.createdAt} />
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {run.feedback ? (
            <Badge variant={run.feedback === "up" ? "success" : "warning"} data-testid="run-feedback" data-value={run.feedback}>
              {run.feedback === "up" ? <ThumbsUpIcon className="size-3" aria-hidden /> : <ThumbsDownIcon className="size-3" aria-hidden />} {run.feedback === "up" ? "Helpful" : "Not helpful"}
            </Badge>
          ) : null}
          {tools > 0 ? <Badge variant="accent">{tools} tool{tools === 1 ? "" : "s"}</Badge> : null}
          <Badge variant={status.variant}>{status.label}</Badge>
          {run.conversationId ? <Link href={`/?c=${run.conversationId}`} className="text-[12.5px] text-primary hover:underline">Open chat</Link> : null}
        </div>
      </div>
      <dl className="my-3 grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-5">
        <div><dt className="text-muted-foreground">Total time</dt><dd className="mt-0.5 font-medium">{ms(run.durationMs)}</dd></div>
        <div><dt className="text-muted-foreground">First words</dt><dd className="mt-0.5 font-medium">{ms(firstText)}</dd></div>
        <div><dt className="text-muted-foreground">Tokens</dt><dd className="mt-0.5 font-medium">{(run.tokensIn + run.tokensOut).toLocaleString()}</dd></div>
        <div><dt className="text-muted-foreground">Cost</dt><dd className="mt-0.5 font-medium">{usd(run.costUsd)}</dd></div>
        <div className="col-span-2 min-w-0 sm:col-span-1"><dt className="text-muted-foreground">Model</dt><dd className="mt-0.5 truncate font-medium" title={run.model ?? undefined}>{run.model?.split(":").pop() ?? "—"}</dd></div>
      </dl>
      {run.events.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground">No step trace was saved for this run.</p>
      ) : (
        <details>
          <summary className="cursor-pointer text-[13px] text-muted-foreground">{run.events.length} steps</summary>
          <ol className="mt-2 flex flex-col gap-1.5">
            {run.events.map(e => {
              const Icon = eventIcon(e);
              const bad = e.status === "failed" || e.status === "blocked";
              return (
                <li key={e.id} className="flex items-start gap-3 rounded-lg border border-border px-3 py-2">
                  <Icon aria-hidden className={bad ? "mt-0.5 size-4 shrink-0 text-danger" : "mt-0.5 size-4 shrink-0 text-muted-foreground"} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium">
                      {EVENT_LABEL[e.kind] ?? e.kind}
                      {e.name && e.kind.startsWith("tool") ? <span className="font-normal text-muted-foreground"> · {e.name}</span> : null}
                    </p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      +{ms(e.atMs)}
                      {e.durationMs !== null ? ` · took ${ms(e.durationMs)}` : ""}
                      {e.tokensIn !== null || e.tokensOut !== null ? ` · ${(e.tokensIn ?? 0) + (e.tokensOut ?? 0)} tokens` : ""}
                      {bad ? ` · ${e.status}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        </details>
      )}
    </li>
  );
}

/** Agent runs for the manager: filter by trigger and outcome, newest first. */
export function RunsView() {
  const [trigger, setTrigger] = useState("");
  const [status, setStatus] = useState("");
  const query = useQuery(runsQueries.list(trigger, status));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Select aria-label="Trigger" value={trigger} onValueChange={setTrigger} className="w-52" options={[{ value: "", label: "All triggers" }, ...Object.entries(TRIGGERS).map(([value, label]) => ({ value, label }))]} />
        <Select aria-label="Outcome" value={status} onValueChange={setStatus} className="w-44" options={[{ value: "", label: "Any outcome" }, ...Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label }))]} />
      </div>
      {query.isPending ? <div className="space-y-2">{[0, 1].map(i => <Skeleton key={i} className="h-28 rounded-xl" />)}</div> : null}
      {query.isError ? <ErrorState error={query.error} onRetry={() => query.refetch()} /> : null}
      {query.isSuccess && !query.data.runs.length ? <EmptyState icon={ActivityIcon} title="No runs yet" description="Ask the planner something or record a disruption and its run shows up here." /> : null}
      {query.isSuccess && query.data.runs.length ? <ul className="space-y-3" data-testid="runs-list">{query.data.runs.map(r => <RunCard key={r.id} run={r} />)}</ul> : null}
    </div>
  );
}

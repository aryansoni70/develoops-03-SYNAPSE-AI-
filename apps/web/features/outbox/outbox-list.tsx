"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronDownIcon, MailIcon } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorState } from "@/components/feedback/states";
import { Badge } from "@/components/ui/badge";
import { RelativeTime } from "@/components/ui/relative-time";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils/cn";
import { outboxQueries } from "./outbox.api";

/** Every email the app recorded or sent (docs/02 screen 6). */
export function OutboxList() {
  const query = useQuery(outboxQueries.list());
  const [open, setOpen] = useState<string | null>(null);
  if (query.isPending) return <div className="space-y-2">{[0, 1].map(i => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>;
  if (query.isError) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const { items, sending, from, override } = query.data;
  return (
    <div className="space-y-4">
      <p className="rounded-xl border border-border bg-panel px-4 py-2.5 text-[13px] text-muted-foreground" data-testid="outbox-mode">
        {sending ? `Sending with Resend from ${from}${override ? ", every email to the demo address with the recipient in the subject" : ""}.` : "No email key set: emails are recorded here, not sent."}
      </p>
      {!items.length ? <EmptyState icon={MailIcon} title="No emails yet" description="Approving a plan emails each assignee their task." /> : (
        <ul className="space-y-2" data-testid="outbox-list">
          {items.map(m => (
            <li key={m.id} className="rounded-xl border border-border bg-background" data-testid="outbox-item" data-status={m.status}>
              <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left" onClick={() => setOpen(o => (o === m.id ? null : m.id))} aria-expanded={open === m.id}>
                <MailIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{m.subject}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">To {m.toName ? `${m.toName} <${m.toEmail}>` : m.toEmail}</span>
                </span>
                <Badge variant={m.status === "sent" ? "success" : m.status === "failed" ? "danger" : "neutral"}>{m.status}</Badge>
                <RelativeTime value={m.sentAt ?? m.createdAt} className="shrink-0 text-[12px] text-muted-foreground" />
                <ChevronDownIcon className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open === m.id && "rotate-180")} aria-hidden />
              </button>
              {open === m.id ? (
                <div className="border-t border-border px-4 py-3">
                  <pre className="whitespace-pre-wrap font-sans text-[13.5px] leading-relaxed">{m.bodyText}</pre>
                  {m.error ? <p className="mt-2 text-[12.5px] text-danger">{m.error}</p> : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

"use client";

/*
 * Chat messages (ported from Aceraa chat-message.tsx; footer after nao's assistant actions,
 * Copyright 2025 nao Labs, Apache-2.0, see /licenses/NAO-APACHE-2.0.txt).
 */
import { CheckIcon, CopyIcon, CornerDownRightIcon, EllipsisIcon, FileSpreadsheetIcon, ThumbsDownIcon, ThumbsUpIcon, ZapIcon } from "lucide-react";
import { memo, useState } from "react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { RelativeTime } from "@/components/ui/relative-time";
import { TextShimmer } from "@/components/ui/text-shimmer";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils/cn";
import type { DisplayMessage } from "../types";
import { ChatTable } from "./chat-table";
import { RecommendationCard } from "@/features/recommendations/recommendation-card";
import { ImportCard } from "@/features/import/components/import-card";
import { ClarificationCard } from "./clarification-card";
import { Markdown } from "./markdown";
import { ReferenceCard } from "./reference-card";
import { ThinkingSteps } from "./thinking-steps";
import { ToolChart, type StoredTimeline } from "./tool-chart";

export interface OpenBriefTarget {
  disruptionId?: string | null;
  tab?: string | null;
  locationId?: string | null;
  productId?: string | null;
}

const TAB_LABEL: Record<string, string> = { overview: "Overview", orders: "Orders", options: "Options", plans: "Plans", activity: "Activity" };

/** "(Attached file: name.csv, importId <uuid>)" is added by the composer; the bubble shows a file chip instead. */
const ATTACHED = /\n*\(Attached file: (.+?), importId [0-9a-f-]{36}\)\s*$/i;

export const UserMessage = memo(function UserMessage({ message }: { message: DisplayMessage }) {
  const attached = ATTACHED.exec(message.text);
  const text = attached ? message.text.replace(ATTACHED, "") : message.text;
  return (
    <div className="group/message flex w-full min-w-0 flex-col items-end gap-1.5" data-role="user">
      {message.answersCardId ? <span className="text-xs text-muted-foreground">Answer to your question</span> : null}
      <div className="ml-auto max-w-[80%] animate-rise rounded-2xl bg-panel px-3 py-2 text-[15px] leading-relaxed break-words whitespace-pre-wrap text-card-foreground">
        {text}
        {attached ? (
          <span className={cn("inline-flex max-w-full items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-[13px]", text && "mt-2 flex w-fit")} data-testid="user-attachment">
            <FileSpreadsheetIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate">{attached[1]}</span>
          </span>
        ) : null}
      </div>
    </div>
  );
});

/** An event run's trigger ("Supplier pause recorded…"): a quiet centred line, not a user bubble. */
export function EventMessage({ message }: { message: DisplayMessage }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground" data-role="event">
      <ZapIcon className="size-3.5 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1">{message.event?.text ?? message.text.replace(/^\[event\]\s*/i, "")}</span>
      <RelativeTime value={message.createdAt} className="shrink-0" />
    </div>
  );
}

export function AssistantMessage({
  message,
  activeStep,
  isLive,
  answeredCardIds,
  onAnswer,
  onFeedback,
  onOpenBrief,
  conversationDisruptionId,
}: {
  message: DisplayMessage;
  activeStep?: string | null;
  isLive?: boolean;
  answeredCardIds: ReadonlySet<string>;
  onAnswer?: (cardId: string, content: string) => Promise<boolean>;
  onFeedback?: (value: "up" | "down") => void;
  onOpenBrief: (target: OpenBriefTarget) => void;
  conversationDisruptionId?: string | null;
}) {
  const working = message.status === "pending" || message.status === "streaming";
  return (
    <article className="group/message flex min-w-0 flex-col gap-3" aria-busy={working} data-role="assistant" data-status={message.status}>
      <ThinkingSteps steps={message.steps} reasoning={message.reasoning} activeStep={isLive ? activeStep : null} thinkingMs={message.thinkingMs} working={working} />

      {message.text ? <Markdown text={message.text} /> : null}

      {message.charts.map(c => (
        <ToolChart
          key={c.chartId}
          chartId={c.chartId}
          spec={c.spec}
          onOpen={(timeline: StoredTimeline | null) => onOpenBrief({ disruptionId: conversationDisruptionId, tab: "overview", locationId: timeline?.locationId, productId: timeline?.productId })}
        />
      ))}
      {message.tables.map((t, i) => <ChatTable key={`${t.title}-${i}`} table={t} />)}
      {message.briefs.map((b, i) => (
        <ReferenceCard key={`${b.disruptionId}-${i}`} title={b.title ?? "Disruption brief"} meta={`Brief · ${TAB_LABEL[b.view] ?? b.view} updated`} onOpen={() => onOpenBrief({ disruptionId: b.disruptionId, tab: b.view })} />
      ))}
      {[...new Set(message.recommendations.map(r => r.recommendationId))].map(id => (
        <RecommendationCard key={id} id={id} variant="compact" onOpen={() => onOpenBrief({ disruptionId: conversationDisruptionId, tab: "plans" })} />
      ))}
      {[...new Set(message.importMappings.map(m => m.importId))].map(id => <ImportCard key={id} importId={id} />)}
      {message.clarifications.map(card => (
        <ClarificationCard key={card.cardId} card={card} answered={answeredCardIds.has(card.cardId)} onAnswer={onAnswer} />
      ))}

      {working && !(isLive && activeStep) ? <TextShimmer showLogo /> : null}

      {message.status === "stopped" ? <p className="text-[13px] text-muted-foreground italic">You stopped this reply.</p> : null}
      {message.status === "error" ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[13px] text-destructive">
          <span className="min-w-0 flex-1">{message.errorMessage ?? "This reply could not be finished. Please try again."}</span>
        </div>
      ) : null}

      {!working && message.text ? <MessageFooter text={message.text} createdAt={message.createdAt} feedback={message.feedback} onFeedback={onFeedback} /> : null}
    </article>
  );
}

/** nao's assistant action buttons: dimmed until hovered, round hover target. */
const ACTION_CLASS =
  "grid size-7 place-items-center rounded-md opacity-60 transition-[opacity,background-color] hover:rounded-full hover:bg-accent hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default";

function MessageFooter({ text, createdAt, feedback, onFeedback }: { text: string; createdAt: string; feedback?: "up" | "down"; onFeedback?: (value: "up" | "down") => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy this reply.");
    }
  }
  return (
    <div className="-ml-1.5 flex items-center gap-1 text-muted-foreground" data-testid="message-actions">
      {onFeedback ? (
        <>
          <Tooltip content={feedback === "up" ? "You marked this helpful" : "Helpful"}>
            <button type="button" aria-label="Mark reply helpful" aria-pressed={feedback === "up"} disabled={Boolean(feedback)} onClick={() => onFeedback("up")} className={cn(ACTION_CLASS, feedback === "up" && "text-primary opacity-100")}>
              <ThumbsUpIcon className="size-4" />
            </button>
          </Tooltip>
          <Tooltip content={feedback === "down" ? "Feedback saved" : "Not helpful"}>
            <button type="button" aria-label="Mark reply not helpful" aria-pressed={feedback === "down"} disabled={Boolean(feedback)} onClick={() => onFeedback("down")} className={cn(ACTION_CLASS, feedback === "down" && "text-primary opacity-100")}>
              <ThumbsDownIcon className="size-4" />
            </button>
          </Tooltip>
        </>
      ) : null}
      <Tooltip content={copied ? "Copied" : "Copy"}>
        <button type="button" aria-label="Copy reply" className={ACTION_CLASS} onClick={() => void copy()}>
          {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
        </button>
      </Tooltip>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(ACTION_CLASS, "outline-none data-[state=open]:opacity-100")} aria-label="More reply actions">
          <EllipsisIcon className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-52">
          <DropdownMenuLabel className="font-normal text-muted-foreground">
            Sent <RelativeTime value={createdAt} />
          </DropdownMenuLabel>
          <DropdownMenuItem onSelect={() => void copy()}>
            <CopyIcon /> Copy as Markdown
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Suggestion chips under the last reply (nao follow-ups). */
export function FollowUps({ suggestions, onPick, disabled }: { suggestions: string[]; onPick: (text: string) => void; disabled?: boolean }) {
  if (!suggestions.length) return null;
  return (
    <div className="flex flex-col items-start gap-1" data-testid="follow-ups" aria-label="Suggested follow-ups">
      {suggestions.map(s => (
        <button key={s} type="button" disabled={disabled} onClick={() => onPick(s)} className="flex items-start gap-2 rounded-md px-1.5 py-1 text-left text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50">
          <CornerDownRightIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {s}
        </button>
      ))}
    </div>
  );
}


"use client";

/*
 * Step and Thought rows (Aceraa thinking-steps.tsx, after nao's inline Expandable; Copyright 2025
 * nao Labs, Apache-2.0, see /licenses/NAO-APACHE-2.0.txt). Finished work folds into one "›" row,
 * the running step shimmers, a failed step is marked. Model reasoning gets its own "Thought" row.
 */
import { ChevronRightIcon, CircleAlertIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils/cn";
import { formatThinkingDuration } from "@/lib/utils/format-time";
import { stepsSummary } from "../lib/to-display-message";
import type { DisplayStep } from "../types";

export function ThinkingSteps({ steps, reasoning, activeStep, thinkingMs, working }: { steps: DisplayStep[]; reasoning: string; activeStep?: string | null; thinkingMs?: number; working: boolean }) {
  const done = working && activeStep ? steps.filter(s => s.status !== "running") : steps;
  if (!done.length && !reasoning && !activeStep) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2" data-testid="steps">
      {reasoning ? <ThoughtRow text={reasoning} thinkingMs={working ? undefined : thinkingMs} live={working && !activeStep && !done.length} /> : null}
      {done.length ? <StepGroup steps={done} /> : null}
      {working && activeStep ? <InlineRow title={activeStep} loading /> : null}
    </div>
  );
}

function ThoughtRow({ text, thinkingMs, live }: { text: string; thinkingMs?: number; live: boolean }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const title = live ? "Thinking" : thinkingMs !== undefined ? `Thought for ${formatThinkingDuration(thinkingMs)}` : "Thought";
  return (
    <div className="flex min-w-0 flex-col">
      <InlineRow title={title} loading={live} expanded={open} onToggle={() => setOpen(v => !v)} controls={bodyId} />
      <div id={bodyId} hidden={!open} className="relative pt-1.5 pl-5">
        <div className="absolute top-1.5 bottom-0 left-[6px] border-l border-border" aria-hidden />
        <p className="max-h-64 overflow-y-auto text-[13px] leading-5 whitespace-pre-wrap text-muted-foreground italic">{text}</p>
      </div>
    </div>
  );
}

function StepGroup({ steps }: { steps: DisplayStep[] }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  return (
    <div className="flex min-w-0 flex-col">
      <InlineRow title={stepsSummary(steps)} expanded={open} onToggle={() => setOpen(v => !v)} controls={bodyId} />
      <div id={bodyId} hidden={!open} className="relative pt-1.5 pl-5">
        <div className="absolute top-1.5 bottom-0 left-[6px] border-l border-border" aria-hidden />
        <ol aria-label="Agent steps" className="flex flex-col gap-1 py-0.5">
          {steps.map((step, index) => (
            <li key={`${step.label}-${index}`} className={cn("flex items-center gap-2 text-sm text-muted-foreground", step.status === "error" && "text-destructive")}>
              {step.status === "error" ? <CircleAlertIcon size={12} className="shrink-0" aria-label="Failed" /> : <ChevronRightIcon size={12} strokeWidth={3.25} className="shrink-0 opacity-60" aria-hidden />}
              <span className="min-w-0 truncate first-letter:uppercase">{step.label}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

function InlineRow({ title, loading, expanded = false, onToggle, controls }: { title: ReactNode; loading?: boolean; expanded?: boolean; onToggle?: () => void; controls?: string }) {
  const content = (
    <>
      <span className="flex size-3 shrink-0 items-center justify-center">
        <ChevronRightIcon size={12} strokeWidth={3.25} className={cn("transition-transform duration-200", expanded && "rotate-90")} aria-hidden />
      </span>
      <span className={cn("min-w-0 flex-1 truncate text-sm font-normal text-foreground first-letter:uppercase", loading && "text-shimmer")}>{title}</span>
    </>
  );
  if (!onToggle) return <div className="flex min-w-0 select-none items-center gap-2" role={loading ? "status" : undefined}>{content}</div>;
  return (
    <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls={controls} className="flex min-w-0 cursor-pointer select-none items-center gap-2 text-left focus-visible:outline-2 focus-visible:outline-ring">
      {content}
    </button>
  );
}

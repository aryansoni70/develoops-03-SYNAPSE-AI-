"use client";

/** The agent's question back to the manager (Aceraa ask-user-card, simplified to one question with options). */
import { CheckIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";

export function ClarificationCard({
  card,
  answered,
  onAnswer,
}: {
  card: { cardId: string; question: string; options?: string[] };
  answered: boolean;
  onAnswer?: (cardId: string, content: string) => Promise<boolean>;
}) {
  const [other, setOther] = useState("");
  const [submitting, setSubmitting] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const done = answered || sent !== null;

  async function answer(value: string) {
    const text = value.trim();
    if (!text || done || submitting || !onAnswer) return;
    setSubmitting(text);
    try {
      if (await onAnswer(card.cardId, text)) setSent(text);
    } finally {
      setSubmitting(null);
    }
  }

  function submitOther(e: FormEvent) {
    e.preventDefault();
    void answer(other);
  }

  return (
    <section className="w-full rounded-xl border border-border bg-panel p-3" aria-label="Question from the planner" data-testid="clarification-card">
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm font-medium">{card.question}</p>
        {done ? <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-primary">Answered</span> : null}
      </div>
      {card.options?.length ? (
        <div className="mt-3 flex flex-col gap-1.5">
          {card.options.map(option => (
            <button
              key={option}
              type="button"
              disabled={done || Boolean(submitting) || !onAnswer}
              onClick={() => void answer(option)}
              className={cn(
                "flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-left text-sm transition-colors hover:bg-accent disabled:cursor-default disabled:hover:bg-background",
                sent === option && "border-primary/60 bg-accent-soft",
              )}
            >
              <span className="min-w-0 flex-1">{option}</span>
              {sent === option ? <CheckIcon className="size-4 text-primary" aria-hidden /> : null}
            </button>
          ))}
        </div>
      ) : null}
      {!done ? (
        <form onSubmit={submitOther} className="mt-3 flex gap-2">
          <Input value={other} onChange={e => setOther(e.target.value)} placeholder={card.options?.length ? "Or type another answer…" : "Type your answer…"} maxLength={1000} aria-label="Your answer" disabled={!onAnswer} />
          <Button type="submit" size="sm" disabled={!other.trim() || Boolean(submitting) || !onAnswer}>Answer</Button>
        </form>
      ) : null}
    </section>
  );
}

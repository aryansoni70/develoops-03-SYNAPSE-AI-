"use client";

import { timeLabel } from "@sto/shared/browser";
import { PencilIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils/cn";

/**
 * Click to edit; Enter or blur saves, Escape cancels. Shows the new value straight away
 * (optimistic) and falls back to the server value when the save fails.
 */
export function EditableCell({
  value,
  display,
  type,
  onSave,
  disabled,
  min,
  label,
  className,
}: {
  value: string | number;
  display?: React.ReactNode;
  type: "number" | "datetime-local";
  onSave: (next: string) => Promise<unknown>;
  disabled?: boolean;
  min?: number;
  label: string;
  className?: string;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value));
  const [pending, setPending] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(String(value));
  }, [value, editing]);
  useEffect(() => {
    if (pending !== null && String(value) === pending) setPending(null);
  }, [value, pending]);
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const commit = async () => {
    setEditing(false);
    // Compare with what the cell shows (a save may still be in flight).
    if (draft === (pending ?? String(value)) || draft === "") return;
    setPending(draft);
    try {
      await onSave(draft);
    } catch {
      setPending(null);
      setDraft(String(value));
    }
  };

  if (editing) {
    return (
      <input
        ref={inputRef}
        aria-label={label}
        type={type}
        min={min}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={e => {
          if (e.key === "Enter") void commit();
          if (e.key === "Escape") {
            setDraft(String(value));
            setEditing(false);
          }
        }}
        className={cn(
          "h-7 rounded-md border border-ring bg-background px-1.5 text-[13px] tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring/30",
          type === "number" ? "w-20" : "w-44",
          className,
        )}
      />
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={`${label}: ${String(value)}. Edit`}
      onClick={() => {
        setDraft(pending ?? String(value));
        setEditing(true);
      }}
      className={cn(
        "group/edit inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-left tabular-nums transition-colors enabled:hover:bg-muted disabled:cursor-default",
        pending !== null && "text-muted-foreground",
        className,
      )}
    >
      {pending !== null ? (type === "number" ? pending : timeLabel(pending)) : (display ?? value)}
      {!disabled ? <PencilIcon className="size-3 opacity-0 transition-opacity group-hover/edit:opacity-60" aria-hidden /> : null}
    </button>
  );
}

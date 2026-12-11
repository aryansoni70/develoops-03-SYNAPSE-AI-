/*
 * Nao-derived selection emphasis adapted to Aceraa's learning-state contract.
 * Nao reference: getnao/nao@75476abf48a48de28bdd707d2dd3213a277b4aa2.
 */
'use client';

import type { ReactNode } from 'react';
import { CheckIcon } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

/**
 * A selectable option row with a radio or checkbox marker, used by question cards and forms
 * ("A website for my business…" style). Renders a real input so keyboard and screen readers work.
 */
export function ChoiceOption({
  name,
  value,
  type = 'radio',
  checked,
  onChange,
  disabled,
  marker,
  title,
  description,
  state,
}: {
  name: string;
  value: string;
  type?: 'radio' | 'checkbox';
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Text shown before the title, such as an option label "A". */
  marker?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** After grading: highlight correct and incorrect options. */
  state?: 'correct' | 'incorrect';
}) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-start gap-3 rounded-lg border border-border-strong bg-surface-raised px-3.5 py-3 transition-colors hover:bg-surface-hover',
        checked && 'border-primary/70 bg-accent-soft hover:bg-accent-soft',
        state === 'correct' && 'border-success/70 bg-success-soft hover:bg-success-soft',
        state === 'incorrect' && 'border-danger/70 bg-danger-soft hover:bg-danger-soft',
        disabled && 'cursor-default hover:bg-surface-raised',
      )}
    >
      <input
        type={type}
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          'mt-0.5 grid size-4 shrink-0 place-items-center border border-input bg-transparent text-primary-foreground transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:opacity-50',
          type === 'radio' ? 'rounded-full' : 'rounded-[4px]',
          checked && 'border-primary bg-primary',
        )}
      >
        {checked && type === 'checkbox' ? <CheckIcon className="size-3" strokeWidth={3} /> : null}
        {checked && type === 'radio' ? <span className="size-1.5 rounded-full bg-primary-foreground" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-2 text-[13.5px] font-medium text-foreground">
          {marker ? <span className="shrink-0 text-muted-foreground">{marker}</span> : null}
          <span className="min-w-0 flex-1">{title}</span>
        </span>
        {description ? <span className="mt-0.5 block text-[13px] text-muted-foreground">{description}</span> : null}
      </span>
    </label>
  );
}

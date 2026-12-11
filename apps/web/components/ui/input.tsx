/*
 * Modified Nao-derived input presentation for Aceraa.
 * Upstream: getnao/nao, apps/frontend/src/components/ui/input.tsx
 * Revision: 75476abf48a48de28bdd707d2dd3213a277b4aa2
 * Copyright 2025 nao Labs; Apache-2.0. See /licenses/NAO-APACHE-2.0.txt.
 */
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export const inputClassName =
  'file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground border-input h-9 w-full min-w-0 rounded-md border bg-transparent px-3 py-1 text-base text-foreground shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input data-slot="input" className={cn(inputClassName, className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea data-slot="textarea" className={cn(inputClassName, 'h-auto min-h-20 resize-y py-2 leading-relaxed', className)} {...props} />;
}

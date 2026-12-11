'use client';

/*
 * Modified Nao-derived tooltip presentation for Aceraa.
 * Upstream: getnao/nao, apps/frontend/src/components/ui/tooltip.tsx
 * Revision: 75476abf48a48de28bdd707d2dd3213a277b4aa2
 * Copyright 2025 nao Labs; Apache-2.0. See /licenses/NAO-APACHE-2.0.txt.
 */
import { Tooltip as TooltipPrimitive } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

export const TooltipProvider = TooltipPrimitive.Provider;

/** Wrap one focusable child with a short label shown on hover and keyboard focus. */
export function Tooltip({
  content,
  children,
  side = 'top',
  className,
  disabled,
}: {
  content: ReactNode;
  children: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  className?: string;
  disabled?: boolean;
}) {
  if (disabled) return <>{children}</>;
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={4}
          className={cn(
            'z-50 max-w-[260px] origin-(--radix-tooltip-content-transform-origin) overflow-hidden rounded-lg border border-border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-md data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0',
            className,
          )}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

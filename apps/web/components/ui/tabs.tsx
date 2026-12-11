'use client';

/*
 * Modified Nao-derived tab and segmented-control presentation for Aceraa.
 * Upstream: getnao/nao, apps/frontend/src/components/ui/tab-bar.tsx and segmented-control.tsx
 * Revision: 75476abf48a48de28bdd707d2dd3213a277b4aa2
 * Copyright 2025 nao Labs; Apache-2.0. See /licenses/NAO-APACHE-2.0.txt.
 */
import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export const Tabs = TabsPrimitive.Root;

/** Underlined tabs; Radix retains keyboard navigation and tabpanel semantics. */
export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('flex items-center gap-5 border-b border-border', className)} {...props} />;
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        '-mb-px relative flex cursor-pointer items-center gap-1.5 border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground data-[state=active]:border-primary data-[state=active]:text-foreground disabled:cursor-not-allowed disabled:opacity-45',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={cn('outline-none', className)} {...props} />;
}

/** Pill segmented control ("Preview | Versions"). */
export function SegmentedList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  return <TabsPrimitive.List className={cn('inline-flex items-center gap-0.5 rounded-lg border border-border bg-surface p-0.5', className)} {...props} />;
}

export function SegmentedTrigger({ className, ...props }: ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      className={cn(
        'h-6 rounded-md px-2 text-[13px] text-muted-foreground transition-colors outline-none hover:text-foreground data-[state=active]:bg-secondary data-[state=active]:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

'use client';

/*
 * Presentation adapted from Nao's Switch (getnao/nao, apps/frontend/src/components/ui/switch.tsx;
 * Copyright 2025 nao Labs; Apache-2.0, see /licenses/NAO-APACHE-2.0.txt). Behaviour stays on Radix.
 */
import { Switch as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export function Switch({ className, ...props }: ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root
      data-slot="switch"
      className={cn(
        'group/switch peer relative inline-flex h-5 w-8 shrink-0 cursor-pointer items-center rounded-full bg-muted px-0.5 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.07)] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <span aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-brand-gradient opacity-0 transition-opacity group-data-[state=checked]/switch:opacity-100" />
      <Primitive.Thumb className="pointer-events-none relative block size-4 translate-x-0 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-3 motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.34,1.56,0.64,1)]" />
    </Primitive.Root>
  );
}

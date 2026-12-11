/*
 * Modified Nao-derived button presentation for Aceraa.
 * Upstream: getnao/nao, apps/frontend/src/components/ui/button.tsx
 * Revision: 75476abf48a48de28bdd707d2dd3213a277b4aa2
 * Copyright 2025 nao Labs; Apache-2.0. See /licenses/NAO-APACHE-2.0.txt.
 */
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { Loader2Icon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export const buttonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:cursor-default disabled:opacity-50 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** Nao default action: lavender fill with dark foreground. */
        primary: 'bg-primary text-primary-foreground hover:bg-primary/90',
        /** Nao brand-gradient action, retained as Aceraa's explicit accent variant. */
        accent: 'bg-[image:var(--gradient-brand)] text-white hover:bg-[image:var(--gradient-brand-hover)]',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        outline: 'border border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground',
        ghost: 'bg-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        danger: 'bg-destructive/60 text-white hover:bg-destructive/75',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:underline',
      },
      size: {
        xs: 'h-7 gap-2 rounded-md px-2 text-xs [&_svg]:size-3.5',
        sm: 'h-7 gap-2 rounded-md px-3 text-xs [&_svg]:size-3.5',
        md: 'h-9 gap-2 rounded-md px-4 py-2 text-sm [&_svg]:size-4',
        lg: 'h-10 rounded-md px-6 text-sm [&_svg]:size-4',
        icon: 'size-9 [&_svg]:size-4',
        'icon-sm': 'size-7 [&_svg]:size-3.5',
      },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Render the child element (e.g. a Link) with button styles. */
  asChild?: boolean;
  /** Disable activation and announce pending work while the action is running. */
  loading?: boolean;
}

export function Button({ className, variant, size, asChild = false, type, loading = false, disabled, children, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      data-slot="button"
      data-variant={variant ?? 'primary'}
      data-size={size ?? 'md'}
      data-loading={loading || undefined}
      type={asChild ? undefined : (type ?? 'button')}
      disabled={asChild ? undefined : disabled || loading}
      aria-busy={loading || undefined}
      aria-disabled={asChild && loading ? true : undefined}
      className={cn(buttonVariants({ variant, size }), loading && 'cursor-progress', className)}
      {...props}
    >
      {/* Slot needs exactly one child element, so the spinner is only added to a real <button>. */}
      {asChild ? children : (
        <>
          {loading ? <Loader2Icon aria-hidden className="size-4 animate-spin motion-reduce:animate-none" /> : null}
          {children}
        </>
      )}
    </Comp>
  );
}

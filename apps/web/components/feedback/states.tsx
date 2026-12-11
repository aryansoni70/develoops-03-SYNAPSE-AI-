import { AlertCircleIcon, Loader2Icon, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { messageOf } from '@/lib/api/api-error';
import { cn } from '@/lib/utils/cn';

export function Spinner({ className, label = 'Loading' }: { className?: string; label?: string }) {
  return <Loader2Icon role="status" aria-label={label} className={cn('size-4 animate-spin text-muted-foreground', className)} />;
}

/** Shown when a list or page has nothing yet. Say what will appear and how to get it. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong px-6 py-10 text-center', className)}>
      {Icon ? (
        <span className="mb-1 grid size-10 place-items-center rounded-lg bg-accent-soft text-primary">
          <Icon className="size-5" />
        </span>
      ) : null}
      <p className="text-sm font-medium text-foreground">{title}</p>
      {description ? <p className="max-w-sm text-[13px] text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** Inline error for a failed load, with a retry. */
export function ErrorState({ error, onRetry, className, title = 'Could not load this' }: { error: unknown; onRetry?: () => void; className?: string; title?: string }) {
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center gap-2 rounded-xl border border-danger/30 bg-danger-soft/40 px-6 py-8 text-center', className)}>
      <AlertCircleIcon className="size-5 text-danger" />
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="max-w-sm text-[13px] text-muted-foreground">{messageOf(error)}</p>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="mt-1 text-[13px] font-medium text-accent-hover hover:underline">
          Try again
        </button>
      ) : null}
    </div>
  );
}

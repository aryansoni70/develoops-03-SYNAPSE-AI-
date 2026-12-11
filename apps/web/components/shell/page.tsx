import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils/cn';

/** Standard page width and padding, so every screen lines up. */
export function PageContainer({ children, className, size = 'default' }: { children: ReactNode; className?: string; size?: 'default' | 'narrow' | 'wide' }) {
  return (
    <div className={cn('mx-auto w-full px-4 py-8 sm:px-8 sm:py-10', size === 'narrow' ? 'max-w-3xl' : size === 'wide' ? 'max-w-7xl' : 'max-w-6xl', className)}>{children}</div>
  );
}

/** Large title, one-line description and actions on the right ("Apps" header style). */
export function PageHeader({ title, description, actions, className }: { title: string; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <header className={cn('mb-8 flex flex-wrap items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        <h1 className="font-display text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[32px]">{title}</h1>
        {description ? <p className="mt-1.5 text-[13.5px] text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** Section heading inside a page. */
export function SectionHeading({ title, action, className }: { title: string; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3 flex items-center justify-between gap-3', className)}>
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {action}
    </div>
  );
}

/** Placeholder for screens that are planned but not built yet. */
export function ComingSoon({ icon: Icon, title, description, points }: { icon: LucideIcon; title: string; description: string; points: string[] }) {
  return (
    <PageContainer size="narrow">
      <div className="flex flex-col items-center rounded-2xl border border-border bg-surface px-6 py-14 text-center">
        <span className="mb-5 grid size-14 place-items-center rounded-2xl bg-accent-soft text-primary">
          <Icon className="size-7" />
        </span>
        <Badge variant="accent" className="mb-3">
          Coming soon
        </Badge>
        <h1 className="font-display text-2xl font-semibold tracking-[-0.02em]">{title}</h1>
        <p className="mt-2 max-w-md text-[13.5px] text-muted-foreground">{description}</p>
        <ul className="mt-6 flex flex-col gap-2 text-left text-[13px] text-muted-foreground">
          {points.map((p) => (
            <li key={p} className="flex items-start gap-2">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
              {p}
            </li>
          ))}
        </ul>
      </div>
    </PageContainer>
  );
}

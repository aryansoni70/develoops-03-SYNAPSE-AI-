'use client';

/*
 * Presentation adapted from Nao's SidebarMenuButton (getnao/nao, apps/frontend/src/components/sidebar-menu-nav.tsx;
 * Copyright 2025 nao Labs; Apache-2.0, see /licenses/NAO-APACHE-2.0.txt).
 */
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils/cn';

const itemClassName =
  'group/nav relative flex w-full min-w-0 shrink-0 cursor-pointer items-center justify-start gap-4 rounded-md p-[10px] text-sm font-medium whitespace-nowrap text-sidebar-foreground transition-[padding,height,background-color] duration-300 outline-none hover:bg-sidebar-accent/50 hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-ring';

/** One row of the sidebar menu. In the collapsed rail it shows only the icon, with the label as a tooltip. */
export function SidebarNavItem({
  href,
  onClick,
  icon: Icon,
  label,
  active,
  collapsed,
  shortcut,
  trailing,
}: {
  href?: string;
  onClick?: () => void;
  icon: LucideIcon;
  label: string;
  active?: boolean;
  collapsed?: boolean;
  /** Shown on hover at the right edge, like Nao's keyboard hints. */
  shortcut?: string;
  trailing?: ReactNode;
}) {
  const className = cn(itemClassName, active && 'bg-sidebar-accent text-sidebar-accent-foreground hover:bg-sidebar-accent', collapsed && 'h-9');
  const content = (
    <>
      <span className="relative flex items-center">
        <Icon className="size-4 shrink-0" aria-hidden />
      </span>
      {collapsed ? (
        <span className="sr-only">{label}</span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center">
          <span className="truncate">{label}</span>
          {shortcut ? <kbd className="absolute right-3 hidden font-sans text-[10px] text-muted-foreground opacity-0 transition-opacity group-hover/nav:opacity-100 md:inline">{shortcut}</kbd> : null}
          {trailing ? <span className="ml-auto pl-2">{trailing}</span> : null}
        </span>
      )}
    </>
  );

  const element = href ? (
    <Link href={href} onClick={onClick} className={className} aria-current={active ? 'page' : undefined}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {content}
    </button>
  );

  return collapsed ? (
    <Tooltip content={label} side="right">
      {element}
    </Tooltip>
  ) : (
    element
  );
}

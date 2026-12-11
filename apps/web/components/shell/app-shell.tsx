"use client";

/* Adapted from Aceraa's AppShell (nao sidebar + main). Desktop: sidebar or rail. Phone: top bar + drawer. */
import { MenuIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, type ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo-mark";
import { NotificationToaster } from "@/features/inbox/components/notification-toaster";
import { SessionProvider, type ClientEmployee } from "@/features/session/session-context";
import { useAppUi } from "@/stores/app-ui.store";
import { cn } from "@/lib/utils/cn";
import { AppSidebar } from "./app-sidebar";
import { SearchDialog } from "./search-dialog";

export function AppShell({ employee, children, overlays }: { employee: ClientEmployee; children: ReactNode; overlays?: ReactNode }) {
  const collapsed = useAppUi(s => s.sidebarCollapsed);
  const mobileOpen = useAppUi(s => s.mobileSidebarOpen);
  const setMobileOpen = useAppUi(s => s.setMobileSidebarOpen);
  const pathname = usePathname();
  useEffect(() => setMobileOpen(false), [pathname, setMobileOpen]);

  return (
    <SessionProvider employee={employee}>
      <NotificationToaster />
      <div className="flex h-dvh overflow-hidden bg-background">
        <a href="#main" className="sr-only z-[100] rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3">
          Skip to content
        </a>
        <aside className={cn("hidden shrink-0 border-r border-sidebar-border transition-[width] duration-300 ease-out md:block", collapsed ? "w-[var(--sidebar-rail-width)]" : "w-[var(--sidebar-width)]")}>
          <Suspense>
            <AppSidebar collapsed={collapsed} />
          </Suspense>
        </aside>

        <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-overlay data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 md:hidden" />
            <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 w-[min(18rem,85vw)] border-r border-sidebar-border bg-sidebar shadow-[var(--shadow-popover)] outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-left data-[state=closed]:animate-out data-[state=closed]:slide-out-to-left md:hidden">
              <DialogPrimitive.Title className="sr-only">Navigation</DialogPrimitive.Title>
              <DialogPrimitive.Description className="sr-only">Pages and recent chats</DialogPrimitive.Description>
              <Suspense>
                <AppSidebar collapsed={false} onNavigate={() => setMobileOpen(false)} />
              </Suspense>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-12 shrink-0 items-center gap-2 border-b border-sidebar-border bg-background px-3 md:hidden">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="grid size-9 shrink-0 place-items-center rounded-md text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-ring"
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
            >
              <MenuIcon className="size-5" aria-hidden />
            </button>
            <LogoMark size={20} />
            <span className="text-sm font-medium">Disruption Planner</span>
          </header>
          <main id="main" tabIndex={-1} className="relative min-h-0 flex-1 overflow-y-auto outline-none">
            {children}
          </main>
        </div>
        <SearchDialog />
        {overlays}
      </div>
    </SessionProvider>
  );
}

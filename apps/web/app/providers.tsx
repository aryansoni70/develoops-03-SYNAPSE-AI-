"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Toaster } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getBrowserQueryClient } from "@/lib/query/query-client";

export function Providers({ children }: { children: ReactNode }) {
  const queryClient = getBrowserQueryClient();
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={300} skipDelayDuration={100}>
        {children}
      </TooltipProvider>
      <Toaster
        theme="light"
        position="bottom-right"
        toastOptions={{ style: { background: "var(--popover)", border: "1px solid var(--border)", color: "var(--foreground)", fontSize: "13px" } }}
      />
    </QueryClientProvider>
  );
}

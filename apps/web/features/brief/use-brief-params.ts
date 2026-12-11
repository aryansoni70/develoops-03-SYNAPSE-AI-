"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useMemo } from "react";
import type { BoardFilterParams } from "./api/board.api";

export const BRIEF_TABS = ["overview", "orders", "options", "plans", "activity"] as const;
export type BriefTab = (typeof BRIEF_TABS)[number];

/** Filters and panel state live in the URL so a brief link can be shared. */
export function useBriefParams() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const brief = params.get("brief");
  const tabParam = params.get("tab");
  const tab: BriefTab = (BRIEF_TABS as readonly string[]).includes(tabParam ?? "") ? (tabParam as BriefTab) : "overview";
  const filters: BoardFilterParams = useMemo(
    () => ({
      disruption: brief && brief !== "board" ? brief : null,
      location: params.get("location"),
      product: params.get("product"),
      tier: params.get("tier"),
      from: params.get("from"),
      to: params.get("to"),
    }),
    [brief, params],
  );

  const set = useCallback(
    (patch: Record<string, string | null | undefined>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === "") next.delete(k);
        else next.set(k, v);
      }
      const s = next.toString();
      router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  return {
    brief,
    tab,
    filters,
    conversationId: params.get("c"),
    set,
    setTab: (t: BriefTab) => set({ tab: t === "overview" ? null : t }),
    openBrief: (id: string) => set({ brief: id }),
    closeBrief: () => set({ brief: null, tab: null, location: null, product: null, tier: null, from: null, to: null }),
  };
}

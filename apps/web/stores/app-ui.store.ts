"use client";

import { create } from "zustand";

/** Shell UI state only (server data lives in TanStack Query). */
interface AppUiStore {
  sidebarCollapsed: boolean;
  mobileSidebarOpen: boolean;
  searchOpen: boolean;
  recordDisruptionOpen: boolean;
  /** Brief "Live" toggle: refetch on every data change. */
  briefLive: boolean;
  /** Chat column width when the brief panel is open (px). */
  chatWidth: number;
  setBriefLive: (live: boolean) => void;
  setChatWidth: (px: number) => void;
  toggleSidebar: () => void;
  setMobileSidebarOpen: (open: boolean) => void;
  setSearchOpen: (open: boolean) => void;
  setRecordDisruptionOpen: (open: boolean) => void;
}

export const useAppUi = create<AppUiStore>()(set => ({
  sidebarCollapsed: false,
  mobileSidebarOpen: false,
  searchOpen: false,
  recordDisruptionOpen: false,
  briefLive: true,
  chatWidth: 520,
  setBriefLive: live => set({ briefLive: live }),
  setChatWidth: px => set({ chatWidth: Math.min(760, Math.max(380, Math.round(px))) }),
  toggleSidebar: () => set(s => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileSidebarOpen: open => set({ mobileSidebarOpen: open }),
  setSearchOpen: open => set({ searchOpen: open }),
  setRecordDisruptionOpen: open => set({ recordDisruptionOpen: open }),
}));

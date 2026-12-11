import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/api-error";
import type { Board } from "@/lib/server/board";
import type { ActivityItem } from "@/lib/server/activity";

export type { Board, ActivityItem };
export type BoardOrder = Board["orders"][number];
export type BoardOption = Board["options"][number];

export interface BoardFilterParams {
  disruption?: string | null;
  location?: string | null;
  product?: string | null;
  tier?: string | null;
  from?: string | null;
  to?: string | null;
}

function search(filters: BoardFilterParams): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export const boardKeys = {
  all: ["board"] as const,
  board: (filters: BoardFilterParams) => [...boardKeys.all, filters] as const,
  activity: () => ["activity"] as const,
};

export const boardQueries = {
  board: (filters: BoardFilterParams, live = true) =>
    queryOptions({
      queryKey: boardKeys.board(filters),
      queryFn: () => apiFetch<Board>(`/api/board${search(filters)}`),
      placeholderData: keepPreviousData,
      // Live: pick up writes made by other people (another browser, approvals) every few seconds.
      refetchInterval: live ? 5_000 : false,
    }),
  activity: () => queryOptions({ queryKey: boardKeys.activity(), queryFn: () => apiFetch<ActivityItem[]>("/api/activity"), refetchInterval: 5_000 }),
};

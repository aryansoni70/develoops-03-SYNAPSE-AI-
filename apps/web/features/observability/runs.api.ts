import { queryOptions } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/api-error";
import type { RunWithContext } from "@/lib/server/agent/observability";

export type RunItem = RunWithContext;
export type RunEvent = RunItem["events"][number];

export const runsQueries = {
  list: (trigger: string, status: string) =>
    queryOptions({
      queryKey: ["runs", trigger, status],
      queryFn: () => apiFetch<{ runs: RunItem[] }>(`/api/runs?${new URLSearchParams({ ...(trigger ? { trigger } : {}), ...(status ? { status } : {}) })}`),
      refetchInterval: 10_000,
    }),
};

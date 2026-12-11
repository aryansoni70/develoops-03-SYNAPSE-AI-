import { queryOptions } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/api-error";

export interface DisruptionRow {
  id: string;
  type: string;
  title: string;
  entityType: string;
  entityId: string;
  startsAt: string;
  endsAt: string;
  magnitude: Record<string, number | string>;
  status: "active" | "resolved";
  source: string;
  recordedBy: string | null;
  conversationId: string | null;
  briefSummary: string | null;
  note: string | null;
  createdAt: string;
  effects: number;
}

export const disruptionKeys = {
  all: ["disruptions"] as const,
  list: (status?: string) => [...disruptionKeys.all, "list", status ?? "all"] as const,
};

export const disruptionQueries = {
  list: (status?: "active" | "resolved") =>
    queryOptions({
      queryKey: disruptionKeys.list(status),
      queryFn: () => apiFetch<DisruptionRow[]>(`/api/disruptions${status ? `?status=${status}` : ""}`),
      refetchInterval: 10_000,
    }),
};

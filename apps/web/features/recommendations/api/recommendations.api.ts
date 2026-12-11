import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { PlanActionInput } from "@sto/shared/browser";
import { apiFetch } from "@/lib/api/api-error";
import type { EditChoices, RecommendationView } from "@/lib/server/recommendations";

export type { EditChoices, RecommendationView };
export type CardAction = RecommendationView["actions"][number];

export interface LiveValidation {
  actions: CardAction[];
  errors: { actionId: string; field: string; message: string }[];
  warnings: { actionId: string; field: string; message: string }[];
  impact: RecommendationView["impact"];
  totals: { saved: number; lost: number; cost: number; unitsMoved: number };
  budgetLeft: number;
}

export const recommendationKeys = {
  all: ["recommendations"] as const,
  list: (filters: { disruption?: string | null; conversation?: string | null }) => [...recommendationKeys.all, "list", filters] as const,
  detail: (id: string) => [...recommendationKeys.all, "detail", id] as const,
  choices: () => [...recommendationKeys.all, "choices"] as const,
};

function search(filters: { disruption?: string | null; conversation?: string | null }) {
  const q = new URLSearchParams();
  if (filters.disruption) q.set("disruption", filters.disruption);
  if (filters.conversation) q.set("conversation", filters.conversation);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Cards poll every 5 s so a second window sees approvals, task updates and staleness. */
export const recommendationQueries = {
  list: (filters: { disruption?: string | null; conversation?: string | null }) =>
    queryOptions({ queryKey: recommendationKeys.list(filters), queryFn: () => apiFetch<RecommendationView[]>(`/api/recommendations${search(filters)}`), refetchInterval: 5_000 }),
  detail: (id: string) => queryOptions({ queryKey: recommendationKeys.detail(id), queryFn: () => apiFetch<RecommendationView>(`/api/recommendations/${id}`), refetchInterval: 5_000 }),
  choices: () => queryOptions({ queryKey: recommendationKeys.choices(), queryFn: () => apiFetch<EditChoices>("/api/recommendations/choices"), staleTime: 10_000 }),
};

export const validateEdit = (id: string, actions: PlanActionInput[], signal?: AbortSignal) =>
  apiFetch<{ validation: LiveValidation; recommendation: null }>(`/api/recommendations/${id}/edit`, { method: "POST", json: { actions }, signal });
export const saveEdit = (id: string, actions: PlanActionInput[]) =>
  apiFetch<{ validation: LiveValidation; recommendation: RecommendationView }>(`/api/recommendations/${id}/edit`, { method: "POST", json: { actions, save: true } });
export const approveCard = (id: string, revision: number, note?: string) =>
  apiFetch<{ recommendation: RecommendationView; taskIds: string[] }>(`/api/recommendations/${id}/approve`, { method: "POST", json: { revision, note: note || null } });
export const rejectCard = (id: string, reason: string) =>
  apiFetch<{ recommendation: RecommendationView; replanning: boolean }>(`/api/recommendations/${id}/reject`, { method: "POST", json: { reason } });

export function invalidateCards(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: recommendationKeys.all });
  void qc.invalidateQueries({ queryKey: ["board"] });
  void qc.invalidateQueries({ queryKey: ["tasks"] });
  void qc.invalidateQueries({ queryKey: ["chat"] });
  void qc.invalidateQueries({ queryKey: ["activity"] });
}

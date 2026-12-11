"use client";

import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Settings } from "@sto/shared";
import { apiFetch, messageOf } from "@/lib/api/api-error";
import { invalidateOperational } from "@/features/data/api/entities.api";

export const settingsKeys = { all: ["settings"] as const };

export const settingsQueries = {
  get: () => queryOptions({ queryKey: settingsKeys.all, queryFn: () => apiFetch<Settings>("/api/settings") }),
};

export type SettingsPatch = Partial<Pick<Settings, "disruptionBudget" | "defaultStrategy" | "priorityWeights">>;

export function usePatchSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ patch }: { patch: SettingsPatch; label?: string }) =>
      apiFetch<{ settings: Settings; staleRecommendations: string[] }>("/api/settings", { method: "PATCH", json: patch }),
    onSuccess: (result, vars) => {
      const stale = result.staleRecommendations.length;
      toast.success(vars.label ?? "Settings saved", { description: stale ? `${stale} draft plan${stale === 1 ? "" : "s"} marked stale` : undefined });
    },
    onError: error => toast.error("Could not save settings", { description: messageOf(error) }),
    onSettled: () => invalidateOperational(qc),
  });
}

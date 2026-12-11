"use client";

import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiFetch, messageOf } from "@/lib/api/api-error";
import { boardKeys } from "@/features/brief/api/board.api";
import { disruptionKeys } from "@/features/disruptions/api/disruptions.api";

export type EntityName = "orders" | "options" | "customers" | "suppliers" | "inventory" | "vehicles" | "employees" | "shipments";

export const entityKeys = {
  all: ["entities"] as const,
  list: (name: EntityName) => [...entityKeys.all, name] as const,
};

export const entityQueries = {
  list: <T = Record<string, unknown>>(name: EntityName) =>
    queryOptions({ queryKey: entityKeys.list(name), queryFn: () => apiFetch<T[]>(`/api/${name}`) }),
};

export interface PatchResult {
  row: Record<string, unknown>;
  dataVersion: number;
  staleRecommendations: string[];
}

/** Every operational mutation invalidates the brief, data tabs, recommendations and activity. */
export function invalidateOperational(qc: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: boardKeys.all }),
    qc.invalidateQueries({ queryKey: boardKeys.activity() }),
    qc.invalidateQueries({ queryKey: entityKeys.all }),
    qc.invalidateQueries({ queryKey: disruptionKeys.all }),
    qc.invalidateQueries({ queryKey: ["recommendations"] }),
    qc.invalidateQueries({ queryKey: ["settings"] }),
  ]);
}

export function usePatchEntity(name: EntityName) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Record<string, unknown>; label?: string }) =>
      apiFetch<PatchResult>(`/api/${name}/${encodeURIComponent(id)}`, { method: "PATCH", json: patch }),
    onSuccess: (result, vars) => {
      const stale = result.staleRecommendations.length;
      toast.success(vars.label ?? `Saved ${vars.id}`, { description: stale ? `${stale} draft plan${stale === 1 ? "" : "s"} marked stale` : undefined });
    },
    onError: (error, vars) => toast.error(`Could not save ${vars.id}`, { description: messageOf(error) }),
    onSettled: () => invalidateOperational(qc),
  });
}

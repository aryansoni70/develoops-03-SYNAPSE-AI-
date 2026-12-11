import { queryOptions } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/api-error";
import type { TaskTransition, TaskView } from "@/lib/server/tasks";

export type { TaskTransition, TaskView };

export const taskKeys = { all: ["tasks"] as const, list: () => ["tasks", "list"] as const };

export const taskQueries = {
  list: () => queryOptions({ queryKey: taskKeys.list(), queryFn: () => apiFetch<TaskView[]>("/api/tasks"), refetchInterval: 5_000 }),
};

export const patchTask = (id: string, body: { action: TaskTransition; reason?: string; assigneeId?: string }) =>
  apiFetch<TaskView>(`/api/tasks/${id}`, { method: "PATCH", json: body });

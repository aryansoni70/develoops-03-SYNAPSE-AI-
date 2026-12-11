import { queryOptions } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/api-error";

export interface NotificationItem {
  id: string;
  kind: string;
  title: string;
  body: string;
  taskId: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
  task: null | { id: string; status: string; title: string; instructions: string; dueAt: string | null; blockedReason: string | null; kind: string; assigneeId: string };
}

export const notificationKeys = {
  all: ["notifications"] as const,
  list: () => [...notificationKeys.all, "list"] as const,
  unread: () => [...notificationKeys.all, "unread"] as const,
};

/** Polled every 5 s while the tab is visible (TanStack pauses intervals in background tabs). */
export const notificationQueries = {
  list: () => queryOptions({ queryKey: notificationKeys.list(), queryFn: () => apiFetch<NotificationItem[]>("/api/notifications"), refetchInterval: 5_000 }),
  unread: () => queryOptions({ queryKey: notificationKeys.unread(), queryFn: () => apiFetch<{ count: number; latest: NotificationItem | null }>("/api/notifications?unread=1"), refetchInterval: 5_000, retry: false }),
};

export const markNotificationRead = (id: string) => apiFetch<{ id: string }>(`/api/notifications/${id}`, { method: "PATCH", json: { read: true } });

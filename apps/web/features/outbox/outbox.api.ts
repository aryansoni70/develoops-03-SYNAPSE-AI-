import { queryOptions } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/api-error";
import type { listOutbox } from "@/lib/server/email";

export type OutboxItem = Awaited<ReturnType<typeof listOutbox>>[number];
export interface OutboxPayload { sending: boolean; from: string; override: boolean; items: OutboxItem[] }

export const outboxQueries = {
  list: () => queryOptions({ queryKey: ["outbox"], queryFn: () => apiFetch<OutboxPayload>("/api/outbox"), refetchInterval: 5_000 }),
};

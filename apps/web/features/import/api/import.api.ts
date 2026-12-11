import { queryOptions } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api/api-error";
import type { CommitResult, ImportData, ImportPreview, UploadResult } from "@/lib/server/import";

export type { CommitResult, ImportData, ImportPreview, UploadResult };

export interface ImportHistoryItem {
  id: string;
  filename: string;
  target: string | null;
  status: "pending" | "previewed" | "committed" | "failed";
  rowsTotal: number;
  rowsOk: number;
  rowsFailed: number;
  createdAt: string;
  employeeId: string | null;
}

export const importKeys = {
  all: ["import"] as const,
  list: () => [...importKeys.all, "list"] as const,
  data: (id: string) => [...importKeys.all, "data", id] as const,
  preview: (id: string, target: string | null, mapping: Record<string, string> | null) => [...importKeys.all, "preview", id, target, mapping] as const,
};

export const importQueries = {
  list: () => queryOptions({ queryKey: importKeys.list(), queryFn: () => apiFetch<ImportHistoryItem[]>("/api/import") }),
};

export const importDataQuery = (id: string) => queryOptions({ queryKey: importKeys.data(id), queryFn: () => apiFetch<ImportData>(`/api/import/${id}`) });

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

export function uploadCsv(body: { filename: string; content: string; conversationId?: string | null }) {
  if (body.content.length > MAX_UPLOAD_BYTES) return Promise.reject(new Error("That file is larger than 5 MB. Import it in smaller pieces."));
  return apiFetch<UploadResult>("/api/import/uploads", { method: "POST", json: body });
}

export function previewCsv(body: { importId: string; target?: string | null; mapping?: Record<string, string> | null }) {
  return apiFetch<ImportPreview>("/api/import/preview", { method: "POST", json: body });
}

export function commitCsv(body: { importId: string; target: string; mapping: Record<string, string> }) {
  return apiFetch<CommitResult>("/api/import/commit", { method: "POST", json: body });
}

/** The chat attachment path: keep the file, then tell the agent which upload the message is about. */
export async function attachToMessage(content: string, attachment: { name: string; content: string }, conversationId: string): Promise<string> {
  const upload = await uploadCsv({ filename: attachment.name, content: attachment.content, conversationId });
  return `${content}\n\n(Attached file: ${upload.filename}, importId ${upload.importId})`;
}

/** A failed API call: HTTP status plus the server's message. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body?: unknown) {
    super(message);
    this.name = "ApiError";
  }
}

export function toApiError(response: Response | undefined, body: unknown): ApiError {
  const message = (body as { error?: string } | undefined)?.error
    ?? (response ? `Request failed (${response.status}).` : "Could not reach the server. Check your connection.");
  return new ApiError(message, response?.status ?? 0, body);
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong. Try again.";
}

/** fetch JSON with our error shape. */
export async function apiFetch<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const response = await fetch(path, {
    ...rest,
    headers: { ...(json !== undefined ? { "content-type": "application/json" } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    credentials: "same-origin",
    cache: "no-store",
  }).catch(() => {
    throw toApiError(undefined, undefined);
  });
  const body: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined") window.location.href = "/login";
    throw toApiError(response, body);
  }
  return body as T;
}

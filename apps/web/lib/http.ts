import { NextResponse } from "next/server";
import type { z } from "zod";

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly body?: Record<string, unknown>) {
    super(message);
  }
}
export const badRequest = (message: string, body?: Record<string, unknown>) => new HttpError(400, message, body);
export const unauthorized = () => new HttpError(401, "Sign in first.");
export const forbidden = (message = "You do not have access to this.") => new HttpError(403, message);
export const notFound = (message = "Not found.") => new HttpError(404, message);
export const conflict = (message: string, body?: Record<string, unknown>) => new HttpError(409, message, body);

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw badRequest("Send a JSON body.");
  }
}

/** Parse a body with a zod schema; the first issue becomes the 400 message. */
export async function parseBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  const parsed = schema.safeParse(await readJson(request));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw badRequest(issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "Invalid request.");
  }
  return parsed.data;
}

/** Wrap a handler with the shared error responses (400/401/403/404/409 with a message, 500 generic + log). */
export async function handle(context: string, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError) return NextResponse.json({ error: error.message, ...(error.body ?? {}) }, { status: error.status });
    console.error(context, error);
    return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
  }
}

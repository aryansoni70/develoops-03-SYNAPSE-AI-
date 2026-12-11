/**
 * Server-sent events over a web `ReadableStream` (replaces Aceraa's Fastify `SseStream`, same
 * behaviour): `send(event, data)`, `comment()`, a comment every 15 s so proxies keep the
 * connection open, and writes ignored once the client has gone.
 */
import "server-only";

export const SSE_HEARTBEAT_MS = 15_000;

export interface SseWriter {
  readonly isClosed: boolean;
  send(event: string, data: unknown): void;
  comment(text: string): void;
  onClose(fn: () => void): void;
  end(): void;
}

export function createSseStream(requestSignal?: AbortSignal): { response: Response; writer: SseWriter } {
  const encoder = new TextEncoder();
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let closed = false;
  const onCloseHandlers: (() => void)[] = [];
  let heartbeat: ReturnType<typeof setInterval> | undefined;

  const markClosed = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    for (const fn of onCloseHandlers.splice(0)) fn();
  };

  const write = (chunk: string) => {
    if (closed) return;
    try {
      controller.enqueue(encoder.encode(chunk));
    } catch {
      markClosed();
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
      c.enqueue(encoder.encode(": connected\n\n"));
      heartbeat = setInterval(() => write(": ping\n\n"), SSE_HEARTBEAT_MS);
    },
    cancel() {
      markClosed();
    },
  });
  requestSignal?.addEventListener("abort", markClosed, { once: true });

  const writer: SseWriter = {
    get isClosed() {
      return closed;
    },
    send(event, data) {
      write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    comment(text) {
      write(`: ${text}\n\n`);
    },
    onClose(fn) {
      if (closed) fn();
      else onCloseHandlers.push(fn);
    },
    end() {
      clearInterval(heartbeat);
      if (closed) return;
      closed = true;
      try {
        controller.close();
      } catch {
        // already closed by the client
      }
    },
  };

  const response = new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
  return { response, writer };
}

/** Parse an SSE body (tests and server-side consumers). */
export function parseSse(body: string): { event: string; data: unknown }[] {
  return body
    .split("\n\n")
    .map(block => block.split("\n"))
    .filter(lines => lines.some(l => l.startsWith("event: ")))
    .map(lines => ({
      event: lines.find(l => l.startsWith("event: "))!.slice(7),
      data: JSON.parse(lines.filter(l => l.startsWith("data: ")).map(l => l.slice(6)).join("\n")),
    }));
}

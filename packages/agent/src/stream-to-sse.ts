/**
 * `streamToSse()` - consume an AI SDK `streamText` `fullStream` and emit the matching chat SSE
 * events (`packages/shared/src/contracts/chat-events.ts`) on a sink, with a 15 s comment heartbeat
 * while the stream is idle so proxies keep the connection open. Ported from Aceraa.
 *
 * The sink is intentionally small (`send`/`comment`) so this module can be unit-tested without a
 * server. `apps/web/lib/server/sse.ts` satisfies it.
 */
import {
  type AsyncIterableStream,
  type FinishReason,
  type TextStreamPart,
  type ToolSet,
} from 'ai';

export interface SseSink {
  send(event: string, data: unknown): void;
  comment(text: string): void;
}

export interface StreamToSseOptions {
  /** Idle time (ms) before a `: ping` comment is sent. Defaults to 15 s. */
  heartbeatMs?: number;
}

export type AgentSseEvent =
  | 'text.delta'
  | 'reasoning.delta'
  | 'step'
  | 'chart'
  | 'table'
  | 'recommendation'
  | 'clarification'
  | 'brief.update'
  | 'follow_ups'
  | 'import_mapping'
  | 'message.end'
  | 'error';

/** UI tools whose successful result is also an SSE event (event name, payload key). */
export const UI_TOOL_EVENTS: Record<string, AgentSseEvent> = {
  display_chart: 'chart',
  display_table: 'table',
  propose_plan: 'recommendation',
  clarification: 'clarification',
  update_brief: 'brief.update',
  suggest_follow_ups: 'follow_ups',
  propose_import_mapping: 'import_mapping',
};

type StopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';

function mapStopReason(reason: FinishReason): StopReason {
  switch (reason) {
    case 'stop':
      return 'end_turn';
    case 'tool-calls':
      return 'tool_use';
    case 'length':
      return 'max_tokens';
    case 'content-filter':
      return 'refusal';
    default:
      return 'other';
  }
}

/** Extracts a message string from an error of any shape. */
function streamErrorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message;
  return 'stream error';
}

/**
 * Consumes `stream` (the `fullStream` of a `streamText` result), mapping each
 * part to an SSE event on `sink`. A `: ping` comment is sent every
 * `heartbeatMs` while the stream is idle - the timer resets on every part, so
 * pings only fire while the model is not producing output.
 *
 * Resolves with the final stop reason once the stream ends.
 */
export async function streamToSse(
  stream: AsyncIterableStream<TextStreamPart<ToolSet>>,
  sink: SseSink,
  { heartbeatMs = 15_000 }: StreamToSseOptions = {},
): Promise<{ stopReason: StopReason | null }> {
  let lastStopReason: StopReason | null = null;
  let ended = false;
  let heartbeat: NodeJS.Timeout | null = null;

  const scheduleHeartbeat = () => {
    if (heartbeat) clearTimeout(heartbeat);
    if (ended) return;
    heartbeat = setTimeout(() => {
      sink.comment('ping');
      scheduleHeartbeat();
    }, heartbeatMs);
  };
  scheduleHeartbeat();

  try {
    for await (const part of stream) {
      scheduleHeartbeat();
      switch (part.type) {
        case 'text-delta':
          sink.send('text.delta', { text: part.text });
          break;
        case 'reasoning-delta':
          if (part.text) sink.send('reasoning.delta', { text: part.text });
          break;
        case 'tool-input-start':
          sink.send('step', { label: part.toolName });
          break;
        case 'tool-result': {
          const event = UI_TOOL_EVENTS[part.toolName];
          const failed = typeof part.output === 'object' && part.output !== null && (part.output as { isError?: unknown }).isError === true;
          if (event && !failed) sink.send(event, { output: part.output });
          break;
        }
        case 'finish':
          lastStopReason = mapStopReason(part.finishReason);
          break;
        case 'abort':
          sink.send('message.end', { stopped: true });
          ended = true;
          break;
        case 'error':
          sink.send('error', { message: streamErrorMessage(part.error) });
          ended = true;
          break;
      }
    }
  } finally {
    if (heartbeat) clearTimeout(heartbeat);
  }

  if (!ended) {
    sink.send('message.end', { stopReason: lastStopReason ?? 'end_turn' });
  }
  return { stopReason: lastStopReason };
}

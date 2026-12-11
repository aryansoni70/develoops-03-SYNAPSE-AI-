/**
 * Provider-independent shapes for model calls (ported from Aceraa `packages/agent/src/types.ts`).
 * `@sto/agent` intentionally does not depend on any other `@sto/*` package.
 */

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; data: string }
  | { type: 'pdf'; data: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; toolUseId: string; content: string; isError?: boolean }
  /** A provider-specific block (for example a thinking block) sent back unchanged. */
  | { type: 'opaque'; provider: string; raw: unknown };

export interface AiMessage {
  role: 'user' | 'assistant';
  content: string | ContentBlock[];
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema for the tool input. */
  inputSchema: Record<string, unknown>;
}

export interface CompletionRequest {
  /** Which agent is calling. Used for routing in the fake provider and for logs. */
  agent: string;
  model: string;
  system: string;
  messages: AiMessage[];
  maxTokens: number;
  tools?: ToolSpec[];
  /** When set, the reply must be one JSON value matching this schema. */
  jsonSchema?: Record<string, unknown>;
  effort?: 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  signal?: AbortSignal;
}

export type StopReason = 'end_turn' | 'tool_use' | 'max_tokens' | 'refusal' | 'other';

export interface CompletionResult {
  content: ContentBlock[];
  stopReason: StopReason;
  model: string;
  usage: { tokensIn: number; tokensOut: number };
  /** Cost in USD for this turn, read from provider metadata when present. */
  costUsd: number | null;
}

export type StreamEvent =
  | { type: 'text'; text: string }
  /** Model reasoning ("thinking") text, shown as the collapsible Thought row. */
  | { type: 'reasoning'; text: string }
  | { type: 'done'; result: CompletionResult };

export interface AiProvider {
  readonly name: string;
  complete(req: CompletionRequest): Promise<CompletionResult>;
  /** Yields text (and reasoning) deltas as they arrive, then exactly one `done` event. */
  stream(req: CompletionRequest): AsyncIterable<StreamEvent>;
}

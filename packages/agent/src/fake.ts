/** Ported from Aceraa `packages/ai/src/fake.ts`; reasoning replies added for the Thought row. */
import type { AiProvider, CompletionRequest, CompletionResult, ContentBlock, StreamEvent } from './types';

export type FakeReply = CompletionResult | ((req: CompletionRequest) => CompletionResult | Promise<CompletionResult>);

/**
 * A scripted provider for tests and offline development.
 * Replies are queued per agent; when the queue is empty, `fallback` answers.
 * Every request is recorded in `calls` so tests can assert what the model was shown.
 */
export class FakeProvider implements AiProvider {
  readonly name = 'fake';
  readonly calls: CompletionRequest[] = [];
  private readonly queues = new Map<string, FakeReply[]>();

  constructor(private readonly fallback: (req: CompletionRequest) => CompletionResult = defaultFallback) {}

  /** Queue replies for an agent ('planner', 'summary', ...). */
  enqueue(agent: string, ...replies: FakeReply[]): this {
    const q = this.queues.get(agent) ?? [];
    q.push(...replies);
    this.queues.set(agent, q);
    return this;
  }

  pending(agent: string): number {
    return this.queues.get(agent)?.length ?? 0;
  }

  reset(): void {
    this.calls.length = 0;
    this.queues.clear();
  }

  async complete(req: CompletionRequest): Promise<CompletionResult> {
    this.calls.push(req);
    const next = this.queues.get(req.agent)?.shift();
    if (!next) return this.fallback(req);
    return typeof next === 'function' ? next(req) : next;
  }

  async *stream(req: CompletionRequest): AsyncIterable<StreamEvent> {
    const result = await this.complete(req);
    for (const block of result.content) {
      if (block.type === 'opaque' && block.provider === 'fake-reasoning') {
        yield { type: 'reasoning', text: String(block.raw) };
        continue;
      }
      if (block.type !== 'text') continue;
      // Emit in small pieces so streaming code paths are exercised.
      for (const piece of block.text.match(/.{1,12}/gs) ?? []) {
        if (req.signal?.aborted) throw abortError();
        yield { type: 'text', text: piece };
        await new Promise((r) => setImmediate(r));
      }
    }
    yield { type: 'done', result };
  }

  // --- reply builders -------------------------------------------------------
  static text(text: string, extra: ContentBlock[] = []): CompletionResult {
    return result([{ type: 'text', text }, ...extra], extra.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
  }

  /** A reply that streams `thought` as reasoning before its text. */
  static withReasoning(thought: string, reply: CompletionResult): CompletionResult {
    return { ...reply, content: [{ type: 'opaque', provider: 'fake-reasoning', raw: thought }, ...reply.content] };
  }

  static json(value: unknown): CompletionResult {
    return result([{ type: 'text', text: JSON.stringify(value) }], 'end_turn');
  }

  static toolCall(name: string, input: unknown, text = '', id = `toolu_${Math.random().toString(36).slice(2, 10)}`): CompletionResult {
    const blocks: ContentBlock[] = text ? [{ type: 'text', text }] : [];
    blocks.push({ type: 'tool_use', id, name, input });
    return result(blocks, 'tool_use');
  }
}

function result(content: ContentBlock[], stopReason: CompletionResult['stopReason']): CompletionResult {
  return { content, stopReason, model: 'fake-model', usage: { tokensIn: 10, tokensOut: 10 }, costUsd: null };
}

/** Offline behaviour: structured calls return nothing valid (so the rule fallback runs); chat gets a placeholder. */
function defaultFallback(req: CompletionRequest): CompletionResult {
  if (req.jsonSchema) return FakeProvider.json({});
  return FakeProvider.text('The planner agent is running in offline mode (AI_PROVIDER=fake). Set AI_PROVIDER=live and NEBIUS_API_KEY to get real replies.');
}

function abortError(): Error {
  const err = new Error('aborted');
  err.name = 'AbortError';
  return err;
}

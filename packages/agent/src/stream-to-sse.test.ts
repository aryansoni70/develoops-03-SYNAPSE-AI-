import { describe, expect, it, vi } from 'vitest';
import { type AsyncIterableStream, type TextStreamPart, type ToolSet } from 'ai';
import { streamToSse, type SseSink } from './stream-to-sse';

type Sent = { event: string; data: unknown };

function makeSink() {
  const sends: Sent[] = [];
  const comments: string[] = [];
  const sink: SseSink = {
    send: (event, data) => sends.push({ event, data }),
    comment: (text) => comments.push(text),
  };
  return { sink, sends, comments };
}

function finishPart(finishReason: 'stop' | 'length' | 'content-filter'): TextStreamPart<ToolSet> {
  return {
    type: 'finish',
    finishReason,
    rawFinishReason: undefined,
    totalUsage: {
      inputTokens: undefined,
      outputTokens: undefined,
      inputTokenDetails: { noCacheTokens: undefined, cacheReadTokens: undefined, cacheWriteTokens: undefined },
      outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
      totalTokens: undefined,
    },
  };
}

function streamOf(...parts: TextStreamPart<ToolSet>[]): AsyncIterableStream<TextStreamPart<ToolSet>> {
  const stream = new ReadableStream<TextStreamPart<ToolSet>>({
    start(controller) {
      for (const part of parts) controller.enqueue(part);
      controller.close();
    },
  });
  return stream as unknown as AsyncIterableStream<TextStreamPart<ToolSet>>;
}

describe('streamToSse', () => {
  it('maps fullStream parts to SSE events in order, then message.end', async () => {
    vi.useFakeTimers();
    try {
      const { sink, sends, comments } = makeSink();
      const result = streamToSse(
        streamOf(
          { type: 'text-delta', id: 't1', text: 'He' },
          { type: 'text-delta', id: 't1', text: 'llo' },
          { type: 'tool-input-start', id: 'c1', toolName: 'get_risk_overview' },
          finishPart('stop'),
        ),
        sink,
      );

      // 15 s of idle time after the last part would ping; not yet elapsed.
      vi.advanceTimersByTime(14_999);
      expect(comments).toEqual([]);

      const { stopReason } = await result;
      expect(stopReason).toBe('end_turn');
      expect(sends).toEqual([
        { event: 'text.delta', data: { text: 'He' } },
        { event: 'text.delta', data: { text: 'llo' } },
        { event: 'step', data: { label: 'get_risk_overview' } },
        { event: 'message.end', data: { stopReason: 'end_turn' } },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('maps length finish reason to max_tokens', async () => {
    const { sink, sends } = makeSink();
    const { stopReason } = await streamToSse(streamOf(finishPart('length')), sink);
    expect(stopReason).toBe('max_tokens');
    expect(sends).toEqual([{ event: 'message.end', data: { stopReason: 'max_tokens' } }]);
  });

  it('maps successful UI tool results to their events and skips failed ones', async () => {
    const { sink, sends } = makeSink();
    const result = (id: string, toolName: string, output: unknown) => ({ type: 'tool-result', toolCallId: id, toolName, input: {}, output, dynamic: true }) as unknown as TextStreamPart<ToolSet>;
    await streamToSse(
      streamOf(
        result('c1', 'display_chart', { content: '{"chartId":"ch1"}', isError: false }),
        result('c2', 'propose_plan', { content: '{"error":"over budget"}', isError: true }),
        result('c3', 'propose_plan', { content: '{"recommendationId":"r1"}', isError: false }),
        result('c4', 'get_risk_overview', { content: '{}', isError: false }),
        { type: 'reasoning-delta', id: 'r', text: 'thinking' } as TextStreamPart<ToolSet>,
        finishPart('stop'),
      ),
      sink,
    );
    expect(sends).toEqual([
      { event: 'chart', data: { output: { content: '{"chartId":"ch1"}', isError: false } } },
      { event: 'recommendation', data: { output: { content: '{"recommendationId":"r1"}', isError: false } } },
      { event: 'reasoning.delta', data: { text: 'thinking' } },
      { event: 'message.end', data: { stopReason: 'end_turn' } },
    ]);
  });

  it('maps abort to message.end{stopped}', async () => {
    const { sink, sends } = makeSink();
    const { stopReason } = await streamToSse(
      streamOf({ type: 'abort', reason: 'client disconnect' }),
      sink,
    );
    expect(stopReason).toBeNull();
    expect(sends).toEqual([{ event: 'message.end', data: { stopped: true } }]);
  });

  it('maps error to the error event', async () => {
    const { sink, sends } = makeSink();
    await streamToSse(
      streamOf({ type: 'error', error: new Error('boom') }),
      sink,
    );
    expect(sends).toEqual([{ event: 'error', data: { message: 'boom' } }]);
  });

  it('sends a : ping heartbeat when the stream is idle (fake timers)', async () => {
    vi.useFakeTimers();
    try {
      const { sink, sends, comments } = makeSink();
      const result = streamToSse(streamOf({ type: 'text-delta', id: 't1', text: 'a' }), sink, {
        heartbeatMs: 15_000,
      });

      vi.advanceTimersByTime(15_000);
      expect(comments).toEqual(['ping']);

      vi.advanceTimersByTime(15_000);
      expect(comments).toEqual(['ping', 'ping']);

      await result;
      expect(sends).toEqual([{ event: 'text.delta', data: { text: 'a' } }, { event: 'message.end', data: { stopReason: 'end_turn' } }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not ping while parts keep arriving', async () => {
    vi.useFakeTimers();
    try {
      const { comments } = makeSink();
      // A stream that never ends keeps the heartbeat reset on every part.
      let resolveStream: (() => void) | undefined;
      const stream = new ReadableStream<TextStreamPart<ToolSet>>({
        start(controller) {
          controller.enqueue({ type: 'text-delta', id: 't1', text: 'a' });
          resolveStream = () => controller.close();
        },
      }) as unknown as AsyncIterableStream<TextStreamPart<ToolSet>>;

      const result = streamToSse(stream, sinkless, { heartbeatMs: 15_000 });
      vi.advanceTimersByTime(15_000);
      expect(comments).toEqual([]);
      resolveStream!();
      await result;
    } finally {
      vi.useRealTimers();
    }
  });
});

const sinkless: SseSink = { send: () => undefined, comment: () => undefined };

import { describe, expect, it, vi } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { AiSdkProvider, type AiSdkProviderDeps } from './provider';
import type { CompletionRequest, StreamEvent } from './types';
import { parseModelRef, type ModelSpec } from './models';
import { type Clock, type GatewayError, RateLimiter } from './limiter';

// A minimal valid 1x1 PNG. Length is a multiple of 4 so atob() does not throw,
// and the bytes match the PNG signature so media-type sniffing detects image/png.
const VALID_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Valid base64 (%PDF-1.4\n). Length is a multiple of 4 so atob() does not throw.
// Not an image signature, so media-type sniffing leaves application/pdf intact.
const VALID_PDF_BASE64 = 'JVBERi0xLjQK';

function makeRequest(overrides: Partial<CompletionRequest> = {}): CompletionRequest {
  return {
    agent: 'test',
    model: 'mock-model',
    system: 'You are a helpful assistant.',
    messages: [{ role: 'user', content: 'Say hello' }],
    maxTokens: 100,
    ...overrides,
  };
}

function textModel(text: string, finishReason: 'stop' | 'length' = 'stop'): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    provider: 'mock',
    modelId: 'mock-text',
    doGenerate: {
      content: [{ type: 'text', text }],
      finishReason: { unified: finishReason, raw: undefined },
      usage: {
        inputTokens: { total: 10, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 5, text: undefined, reasoning: undefined },
      },
      warnings: [],
    },
  });
}

describe('AiSdkProvider.complete', () => {
  it('returns text content, end_turn stop reason and usage from a text reply', async () => {
    const model = textModel('Hello world', 'stop');
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    const result = await provider.complete(makeRequest());

    expect(result.content).toEqual([{ type: 'text', text: 'Hello world' }]);
    expect(result.stopReason).toBe('end_turn');
    expect(result.model).toBe('mock-model');
    expect(result.usage).toEqual({ tokensIn: 10, tokensOut: 5 });
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('maps length finish reason to max_tokens', async () => {
    const model = textModel('truncated', 'length');
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    const result = await provider.complete(makeRequest());

    expect(result.stopReason).toBe('max_tokens');
  });

  it('passes json schema as output and returns JSON text', async () => {
    const model = textModel('{"answer":42}', 'stop');
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    const result = await provider.complete(
      makeRequest({ jsonSchema: { type: 'object', properties: { answer: { type: 'number' } } } }),
    );

    expect(result.content).toEqual([{ type: 'text', text: '{"answer":42}' }]);
    expect(result.stopReason).toBe('end_turn');
    expect(model.doGenerateCalls).toHaveLength(1);
    // The schema itself must reach the model (json_schema mode), not just "reply in JSON".
    expect(model.doGenerateCalls[0]!.responseFormat).toMatchObject({
      type: 'json',
      schema: { type: 'object', properties: { answer: { type: 'number' } } },
    });
  });

  it('returns cut-off JSON as text instead of throwing, so the contract check can retry', async () => {
    const model = textModel('{"title":"Pendulum","html":"<!doctype html><html><bo', 'length');
    const provider = new AiSdkProvider({ resolveModel: () => model });

    const result = await provider.complete(makeRequest({ jsonSchema: { type: 'object', properties: { title: { type: 'string' } } } }));

    expect(result.content).toEqual([{ type: 'text', text: '{"title":"Pendulum","html":"<!doctype html><html><bo' }]);
    expect(result.stopReason).toBe('max_tokens');
  });

  it('sends the requested reasoning effort, and nothing when none is set', async () => {
    const model = textModel('ok', 'stop');
    const provider = new AiSdkProvider({ resolveModel: () => model });

    await provider.complete(makeRequest({ effort: 'medium' }));
    await provider.complete(makeRequest({ effort: 'max' }));
    await provider.complete(makeRequest());

    expect(model.doGenerateCalls.map((c) => c.reasoning)).toEqual(['medium', 'xhigh', undefined]);
  });

  it('passes the abort signal to generateText', async () => {
    const model = textModel('ok', 'stop');
    const controller = new AbortController();
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    await provider.complete(makeRequest({ signal: controller.signal }));

    expect(model.doGenerateCalls).toHaveLength(1);
    expect(model.doGenerateCalls[0]!.abortSignal).toBeInstanceOf(AbortSignal);
    expect(model.doGenerateCalls[0]!.abortSignal).not.toBe(controller.signal);
  });

  it('passes tools to generateText and maps a model tool call to a tool_use block', async () => {
    const model = new MockLanguageModelV4({
      provider: 'mock',
      modelId: 'mock-tool',
      doGenerate: {
        content: [
          {
            type: 'tool-call',
            toolCallId: 'tc_1',
            toolName: 'get_weather',
            input: '{"city":"Paris"}',
          },
        ],
        finishReason: { unified: 'tool-calls', raw: undefined },
        usage: {
          inputTokens: { total: 10, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 5, text: undefined, reasoning: undefined },
        },
        warnings: [],
      },
    });
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    const result = await provider.complete(
      makeRequest({
        tools: [{ name: 'get_weather', description: 'Weather', inputSchema: { type: 'object' } }],
      }),
    );

    expect(result.stopReason).toBe('tool_use');
    expect(result.content).toEqual([
      { type: 'tool_use', id: 'tc_1', name: 'get_weather', input: { city: 'Paris' } },
    ]);
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(model.doGenerateCalls[0]!.tools).toEqual([
      expect.objectContaining({ name: 'get_weather' }),
    ]);
  });

  it('sends tool_result as a tool message with the tool name looked up from tool_use', async () => {
    const model = textModel('done', 'stop');
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    const result = await provider.complete({
      ...makeRequest(),
      tools: [{ name: 'get_weather', description: 'Weather', inputSchema: { type: 'object' } }],
      messages: [
        {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tc_1', name: 'get_weather', input: { city: 'Paris' } }],
        },
        {
          role: 'user',
          content: [{ type: 'tool_result', toolUseId: 'tc_1', content: '20 °C' }],
        },
      ],
    });

    expect(result.content).toEqual([{ type: 'text', text: 'done' }]);
    expect(model.doGenerateCalls).toHaveLength(1);

    const call = model.doGenerateCalls[0]! as Record<string, unknown>;
    const messages = call.prompt as unknown as Array<{
      role: string;
      content: unknown;
    }>;
    // assistant message carries the tool-call part (prompt[0] is the system message)
    expect(messages[1]).toEqual({
      role: 'assistant',
      content: [
        { type: 'tool-call', toolCallId: 'tc_1', toolName: 'get_weather', input: { city: 'Paris' } },
      ],
    });
    // user tool_result becomes a `tool` message; tool name is looked up from the tool_use block
    expect(messages[2]).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'tc_1',
          toolName: 'get_weather',
          output: { type: 'text', value: '20 °C' },
        },
      ],
    });
    expect(call.tools).toEqual([
      expect.objectContaining({ name: 'get_weather' }),
    ]);
  });

  describe('images and PDFs', () => {
    it('maps an image block to a file part with image media type in the model prompt', async () => {
      const model = textModel('ok', 'stop');
      const deps: AiSdkProviderDeps = { resolveModel: () => model };
      const provider = new AiSdkProvider(deps);

      await provider.complete(
        makeRequest({
          messages: [
            {
              role: 'user',
              content: [{ type: 'image', data: VALID_PNG_BASE64, mediaType: 'image/png' }],
            },
          ],
        }),
      );

      expect(model.doGenerateCalls).toHaveLength(1);
      const call = model.doGenerateCalls[0] as Record<string, unknown>;
      const messages = call.prompt as unknown as Array<{
        role: string;
        content: unknown;
      }>;
      const userMsg = messages.find((m) => m.role === 'user');
      expect(userMsg).toBeDefined();
      const parts = userMsg!.content as unknown as Array<{
        type: string;
        mediaType: string;
        data: { type: string; data: string };
      }>;
      // AI SDK v7 converts legacy "image" content parts to "file" parts internally.
      const filePart = parts.find((p) => p.type === 'file');
      expect(filePart).toEqual({
        type: 'file',
        mediaType: 'image/png',
        data: { type: 'data', data: VALID_PNG_BASE64 },
      });
    });

    it('maps a pdf block to a file part when the model supports pdf', async () => {
      const model = textModel('ok', 'stop');
      const pdfSpec: ModelSpec = {
        ref: parseModelRef('nebius:mock-model'),
        inputs: ['text', 'pdf'],
        tools: true,
        json: true,
        maxOutput: 4096,
        latency: 'normal',
      };
      const deps: AiSdkProviderDeps = {
        resolveModel: () => model,
        modelSpec: () => pdfSpec,
      };
      const provider = new AiSdkProvider(deps);

      await provider.complete(
        makeRequest({
          messages: [{ role: 'user', content: [{ type: 'pdf', data: VALID_PDF_BASE64 }] }],
        }),
      );

      expect(model.doGenerateCalls).toHaveLength(1);
      const call = model.doGenerateCalls[0] as Record<string, unknown>;
      const messages = call.prompt as unknown as Array<{
        role: string;
        content: unknown;
      }>;
      const userMsg = messages.find((m) => m.role === 'user');
      expect(userMsg).toBeDefined();
      const parts = userMsg!.content as unknown as Array<{
        type: string;
        data: { type: string; data: string };
        mediaType: string;
      }>;
      const filePart = parts.find((p) => p.type === 'file');
      expect(filePart).toEqual({
        type: 'file',
        mediaType: 'application/pdf',
        data: { type: 'data', data: VALID_PDF_BASE64 },
      });
    });

    it('refuses a pdf block when the model does not accept pdf (no page rendering in this app)', async () => {
      const model = textModel('ok', 'stop');
      const noPdfSpec: ModelSpec = {
        ref: parseModelRef('nebius:mock-model'),
        inputs: ['text'],
        tools: true,
        json: true,
        maxOutput: 4096,
        latency: 'normal',
      };
      const provider = new AiSdkProvider({ resolveModel: () => model, modelSpec: () => noPdfSpec });
      await expect(
        provider.complete(makeRequest({ messages: [{ role: 'user', content: [{ type: 'pdf', data: VALID_PDF_BASE64 }] }] })),
      ).rejects.toThrow(/does not accept PDF/);
      expect(model.doGenerateCalls).toHaveLength(0);
    });
  });

  describe('rate limiter', () => {
    it('retries on 429 and then succeeds', async () => {
      const fakeClock: Clock = { now: () => 1000 };
      const sleep = vi.fn().mockResolvedValue(undefined);
      const limiter = new RateLimiter({ nebius: { requestsPerMinute: 60 } }, fakeClock);

      let generateCallCount = 0;
      const model = new MockLanguageModelV4({
        provider: 'mock',
        modelId: 'mock-model',
        doGenerate: async () => {
          generateCallCount += 1;
          if (generateCallCount === 1) {
            const err = new Error('rate limited') as unknown as GatewayError;
            err.status = 429;
            throw err;
          }
          return {
            content: [{ type: 'text', text: 'success' }],
            finishReason: { unified: 'stop', raw: undefined },
            usage: {
              inputTokens: { total: 10, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 5, text: undefined, reasoning: undefined },
            },
            warnings: [],
          };
        },
      });

      const deps: AiSdkProviderDeps = {
        resolveModel: () => model,
        limiter,
        clock: fakeClock,
        sleep,
      };
      const provider = new AiSdkProvider(deps);

      const result = await provider.complete(makeRequest({ model: 'nebius:mock-model' }));

      expect(result.content).toEqual([{ type: 'text', text: 'success' }]);
      expect(result.stopReason).toBe('end_turn');
      expect(model.doGenerateCalls).toHaveLength(2);
      expect(sleep).toHaveBeenCalled();
    });
  });

  it('maps an error tool_result to an error-text output', async () => {
    const model = textModel('done', 'stop');
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    await provider.complete({
      ...makeRequest(),
      messages: [
        {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'tc_2', name: 'add', input: { a: 1, b: 2 } }],
        },
        {
          role: 'user',
          content: [{ type: 'tool_result', toolUseId: 'tc_2', content: 'boom', isError: true }],
        },
      ],
    });

    const call = model.doGenerateCalls[0]! as Record<string, unknown>;
    const messages = call.prompt as unknown as Array<{
      role: string;
      content: unknown;
    }>;
    // assistant is prompt[1] (prompt[0] is the system message); tool message is prompt[2]
    expect(messages[2]).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'tc_2',
          toolName: 'add',
          output: { type: 'error-text', value: 'boom' },
        },
      ],
    });
  });
});

describe('AiSdkProvider.stream', () => {
  function streamModel(text: string, finishReason: 'stop' | 'length' = 'stop'): MockLanguageModelV4 {
    return new MockLanguageModelV4({
      provider: 'mock',
      modelId: 'mock-stream',
      doStream: async () => {
        const parts = [
          { type: 'text-start', id: 't1' },
          ...text.split('').map((ch) => ({ type: 'text-delta', id: 't1', delta: ch })),
          { type: 'text-end', id: 't1' },
          {
            type: 'finish',
            usage: {
              inputTokens: { total: 10, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: text.length, text: undefined, reasoning: undefined },
            },
            finishReason: { unified: finishReason, raw: undefined },
          },
        ];
        const stream = new ReadableStream({
          start(controller) {
            for (const p of parts) controller.enqueue(p);
            controller.close();
          },
        });
        return { stream };
      },
    });
  }

  it('yields text deltas in order, then exactly one done with the mapped result', async () => {
    const model = streamModel('hello', 'stop');
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    const events: StreamEvent[] = [];
    for await (const ev of provider.stream(makeRequest())) {
      events.push(ev);
    }

    const textEvents = events.filter((e): e is Extract<StreamEvent, { type: 'text' }> => e.type === 'text');
    expect(textEvents.map((e) => e.text)).toEqual(['h', 'e', 'l', 'l', 'o']);

    const doneEvents = events.filter((e): e is Extract<StreamEvent, { type: 'done' }> => e.type === 'done');
    expect(doneEvents).toHaveLength(1);
    expect(doneEvents[0]!.result).toEqual({
      content: [{ type: 'text', text: 'hello' }],
      stopReason: 'end_turn',
      model: 'mock-model',
      usage: { tokensIn: 10, tokensOut: 5 },
      costUsd: null,
    });
    expect(model.doStreamCalls).toHaveLength(1);
    expect(model.doStreamCalls[0]!.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('maps length finish reason to max_tokens', async () => {
    const model = streamModel('truncated', 'length');
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);

    const events: StreamEvent[] = [];
    for await (const ev of provider.stream(makeRequest())) {
      events.push(ev);
    }

    const doneEvents = events.filter((e): e is Extract<StreamEvent, { type: 'done' }> => e.type === 'done');
    expect(doneEvents).toHaveLength(1);
    expect(doneEvents[0]!.result.stopReason).toBe('max_tokens');
  });

  it('passes the abort signal through and completes the stream', async () => {
    const model = streamModel('hello', 'stop');
    const deps: AiSdkProviderDeps = { resolveModel: () => model };
    const provider = new AiSdkProvider(deps);
    const controller = new AbortController();

    const events: StreamEvent[] = [];
    for await (const ev of provider.stream(makeRequest({ signal: controller.signal }))) {
      events.push(ev);
    }

    expect(events.filter((e): e is Extract<StreamEvent, { type: 'text' }> => e.type === 'text').map((e) => e.text)).toEqual(['h', 'e', 'l', 'l', 'o']);
    expect(events.filter((e): e is Extract<StreamEvent, { type: 'done' }> => e.type === 'done')).toHaveLength(1);

    expect(model.doStreamCalls).toHaveLength(1);
    expect(model.doStreamCalls[0]!.abortSignal).toBeInstanceOf(AbortSignal);
    expect(model.doStreamCalls[0]!.abortSignal).not.toBe(controller.signal);
  });

  it('yields reasoning deltas separately from text (the Thought row)', async () => {
    const model = new MockLanguageModelV4({
      provider: 'mock',
      modelId: 'mock-stream',
      doStream: async () => {
        const parts = [
          { type: 'reasoning-start', id: 'r1' },
          { type: 'reasoning-delta', id: 'r1', delta: 'Check stock first.' },
          { type: 'reasoning-end', id: 'r1' },
          { type: 'text-start', id: 't1' },
          { type: 'text-delta', id: 't1', delta: 'PU-216 breaks first.' },
          { type: 'text-end', id: 't1' },
          {
            type: 'finish',
            usage: {
              inputTokens: { total: 10, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
              outputTokens: { total: 8, text: undefined, reasoning: undefined },
            },
            finishReason: { unified: 'stop', raw: undefined },
          },
        ];
        return { stream: new ReadableStream({ start(c) { for (const p of parts) c.enqueue(p as never); c.close(); } }) };
      },
    });
    const provider = new AiSdkProvider({ resolveModel: () => model });
    const events: StreamEvent[] = [];
    for await (const ev of provider.stream(makeRequest())) events.push(ev);
    expect(events.filter(e => e.type !== 'done')).toEqual([
      { type: 'reasoning', text: 'Check stock first.' },
      { type: 'text', text: 'PU-216 breaks first.' },
    ]);
  });
});

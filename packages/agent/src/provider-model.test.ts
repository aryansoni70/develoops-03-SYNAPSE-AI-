import { describe, expect, it, vi } from 'vitest';
import { generateText, streamText, tool, jsonSchema } from 'ai';
import { FakeProvider } from './fake';
import { providerAsLanguageModel } from './provider-model';
import type { CompletionRequest } from './types';

const MODEL_OPTS = { agent: 'planner', model: 'fake-model' } as const;

function makeModel(fake: FakeProvider, opts: Partial<{ agent: string; model: string; effort: CompletionRequest['effort'] }> = {}) {
  return providerAsLanguageModel(fake, { agent: 'planner', model: 'fake-model', ...opts });
}

describe('providerAsLanguageModel', () => {
  describe('generateText (doGenerate)', () => {
    it('returns text content, stop finish reason and usage from a text reply', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.text('Hello world'));
      const model = makeModel(fake);

      const result = await generateText({
        model,
        messages: [{ role: 'user', content: 'Hi' }],
      });

      expect(result.text).toBe('Hello world');
      expect(result.finishReason).toBe('stop');
      expect(result.rawFinishReason).toBeUndefined();
      expect(result.usage.inputTokens).toBe(10);
      expect(result.usage.outputTokens).toBe(10);
      expect(result.providerMetadata).toEqual({ sto: { costUsd: null } });

      expect(fake.calls).toHaveLength(1);
      expect(fake.calls[0]).toMatchObject({
        agent: 'planner',
        model: 'fake-model',
        system: '',
        messages: [{ role: 'user', content: 'Hi' }],
        maxTokens: 4096,
        effort: undefined,
        signal: undefined,
      });
    });

    it('maps tool_use to tool-calls finish reason', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.toolCall('add', { a: 1, b: 2 }, 'computing'));
      const model = makeModel(fake);

      const result = await generateText({
        model,
        messages: [{ role: 'user', content: 'What is 1 + 2?' }],
      });

      expect(result.finishReason).toBe('tool-calls');
      expect(result.toolCalls).toHaveLength(1);
      expect(result.toolCalls[0]!.toolCallId).toMatch(/^toolu_/);
      expect(result.toolCalls[0]!.toolName).toBe('add');
      expect(result.providerMetadata).toEqual({ sto: { costUsd: null } });
    });

    it('maps refusal to content-filter finish reason', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', () => ({
        content: [{ type: 'text', text: 'I cannot do that.' }],
        stopReason: 'refusal' as const,
        model: 'fake-model',
        usage: { tokensIn: 10, tokensOut: 10 },
        costUsd: null,
      }));
      const model = makeModel(fake);

      const result = await generateText({
        model,
        messages: [{ role: 'user', content: 'Do something bad' }],
      });

      expect(result.finishReason).toBe('content-filter');
    });

    it('maps max_tokens to length finish reason', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', () => ({
        content: [{ type: 'text', text: 'truncated' }],
        stopReason: 'max_tokens' as const,
        model: 'fake-model',
        usage: { tokensIn: 10, tokensOut: 10 },
        costUsd: null,
      }));
      const model = makeModel(fake);

      const result = await generateText({
        model,
        messages: [{ role: 'user', content: 'Write a long essay' }],
      });

      expect(result.finishReason).toBe('length');
    });

    it('forwards effort and abort signal to the provider request', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.text('ok'));
      const controller = new AbortController();
      const model = makeModel(fake, { effort: 'high', model: 'effort-model' });

      await generateText({
        model,
        messages: [{ role: 'user', content: 'Hi' }],
        abortSignal: controller.signal,
      });

      expect(fake.calls[0]!.effort).toBe('high');
      expect(fake.calls[0]!.signal).toBe(controller.signal);
    });
  });

  describe('streamText (doStream)', () => {
    it('yields text deltas then finish with stop reason and usage', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.text('Hello world'));
      const model = makeModel(fake);

      const result = streamText({
        model,
        messages: [{ role: 'user', content: 'Hi' }],
      });

      const parts: unknown[] = [];
      for await (const part of result.fullStream) {
        parts.push(part);
      }

      const textDeltas = parts.filter((p) => (p as { type: string }).type === 'text-delta');
      expect(textDeltas.map((p) => (p as { text: string }).text).join('')).toBe('Hello world');

      const finishParts = parts.filter((p) => (p as { type: string }).type === 'finish');
      expect(finishParts).toHaveLength(1);
      expect((finishParts[0] as { finishReason: string }).finishReason).toBe('stop');
      expect((finishParts[0] as { rawFinishReason: string | undefined }).rawFinishReason).toBeUndefined();
      expect((finishParts[0] as { totalUsage: { inputTokens: number; outputTokens: number } }).totalUsage).toMatchObject({
        inputTokens: 10,
        outputTokens: 10,
      });
      // providerMetadata is on the finish-step stream part and the result, not the finish part.
      expect(await result.providerMetadata).toEqual({ sto: { costUsd: null } });
    });

    it('yields tool-call parts with JSON input and tool-calls finish reason', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.toolCall('search', { q: 'hello' }, 'searching'));
      const model = makeModel(fake);

      const result = streamText({
        model,
        messages: [{ role: 'user', content: 'Search for hello' }],
      });

      const parts: unknown[] = [];
      for await (const part of result.fullStream) {
        parts.push(part);
      }

      const toolCalls = parts.filter((p) => (p as { type: string }).type === 'tool-call');
      expect(toolCalls).toHaveLength(1);
      const tc = toolCalls[0] as { toolCallId: string; toolName: string; input: unknown };
      expect(tc.toolName).toBe('search');
      expect(tc.input).toEqual({ q: 'hello' });

      const finishParts = parts.filter((p) => (p as { type: string }).type === 'finish');
      expect((finishParts[0] as { finishReason: string }).finishReason).toBe('tool-calls');
    });

    it('maps refusal to content-filter in stream finish', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', () => ({
        content: [{ type: 'text', text: 'I cannot do that.' }],
        stopReason: 'refusal' as const,
        model: 'fake-model',
        usage: { tokensIn: 10, tokensOut: 10 },
        costUsd: null,
      }));
      const model = makeModel(fake);

      const result = streamText({
        model,
        messages: [{ role: 'user', content: 'Do something bad' }],
      });

      const parts: unknown[] = [];
      for await (const part of result.fullStream) {
        parts.push(part);
      }

      const finishParts = parts.filter((p) => (p as { type: string }).type === 'finish');
      expect((finishParts[0] as { finishReason: string }).finishReason).toBe('content-filter');
    });
  });

  describe('prompt conversion (SDK v4 → CompletionRequest)', () => {
    it('joins multiple system messages into one system string', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.text('ok'));
      const model = makeModel(fake);

      await generateText({
        model,
        messages: [
          { role: 'system', content: 'You are a tutor.' },
          { role: 'system', content: 'Be helpful.' },
          { role: 'user', content: 'Hi' },
        ],
        allowSystemInMessages: true,
      });

      expect(fake.calls[0]!.system).toBe('You are a tutor.\nBe helpful.');
    });

    it('converts assistant tool-call parts to tool_use blocks', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.text('done'));
      const model = makeModel(fake);

      await generateText({
        model,
        messages: [
          { role: 'user', content: 'Call a tool' },
          {
            role: 'assistant',
            content: [
              { type: 'text', text: 'Calling...' },
              { type: 'tool-call', toolCallId: 'tc_1', toolName: 'add', input: { a: 1, b: 2 } },
            ],
          },
          {
            role: 'tool',
            content: [
              { type: 'tool-result', toolCallId: 'tc_1', toolName: 'add', output: { type: 'text', value: '3' } },
            ],
          },
          { role: 'user', content: 'OK' },
        ],
      });

      expect(fake.calls[0]!.messages).toEqual([
        { role: 'user', content: 'Call a tool' },
        {
          role: 'assistant',
          content: [
            { type: 'text', text: 'Calling...' },
            { type: 'tool_use', id: 'tc_1', name: 'add', input: { a: 1, b: 2 } },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'tool_result', toolUseId: 'tc_1', content: '3', isError: undefined }],
        },
        { role: 'user', content: 'OK' },
      ]);
    });

    it('converts tool messages to user messages of tool_result blocks', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.text('done'));
      const model = makeModel(fake);

      await generateText({
        model,
        messages: [
          { role: 'user', content: 'Call a tool' },
          {
            role: 'assistant',
            content: [{ type: 'tool-call', toolCallId: 'tc_1', toolName: 'add', input: { a: 1, b: 2 } }],
          },
          {
            role: 'tool',
            content: [
              {
                type: 'tool-result',
                toolCallId: 'tc_1',
                toolName: 'add',
                output: { type: 'text', value: '3' },
              },
            ],
          },
        ],
      });

      expect(fake.calls[0]!.messages).toEqual([
        { role: 'user', content: 'Call a tool' },
        { role: 'assistant', content: [{ type: 'tool_use', id: 'tc_1', name: 'add', input: { a: 1, b: 2 } }] },
        {
          role: 'user',
          content: [{ type: 'tool_result', toolUseId: 'tc_1', content: '3', isError: undefined }],
        },
      ]);
    });

    it('converts file parts to image and pdf blocks', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.text('ok'));
      const model = makeModel(fake);

      const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const pdfBase64 = 'JVBERi0xLjQK';

      await generateText({
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Look at this image' },
              { type: 'file', mediaType: 'image/png', data: { type: 'data', data: pngBase64 } },
              { type: 'file', mediaType: 'application/pdf', data: { type: 'data', data: pdfBase64 } },
            ],
          },
        ],
      });

      expect(fake.calls[0]!.messages).toEqual([
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Look at this image' },
            { type: 'image', mediaType: 'image/png', data: pngBase64 },
            { type: 'pdf', data: pdfBase64 },
          ],
        },
      ]);
    });

    it('converts SDK tools to ToolSpec[]', async () => {
      const fake = new FakeProvider();
      fake.enqueue('planner', FakeProvider.text('ok'));
      const model = makeModel(fake);

      await generateText({
        model,
        messages: [{ role: 'user', content: 'Hi' }],
        tools: {
          add: tool({
            description: 'Add two numbers',
            inputSchema: jsonSchema({
              type: 'object',
              properties: { a: { type: 'number' }, b: { type: 'number' } },
            }),
          }),
        },
      });

      expect(fake.calls[0]!.tools).toEqual([
        {
          name: 'add',
          description: 'Add two numbers',
          inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } } },
        },
      ]);
    });
  });
});

describe('providerAsLanguageModel stream without a final result', () => {
  it('fails instead of hanging when the provider stream ends without done', async () => {
    const broken = {
      name: 'broken',
      complete: async () => FakeProvider.text('unused'),
      async *stream() {
        yield { type: 'text' as const, text: 'partial' };
      },
    };
    const result = streamText({ model: providerAsLanguageModel(broken, MODEL_OPTS), prompt: 'x' });
    const drain = async () => {
      for await (const part of result.fullStream) if (part.type === 'error') throw part.error;
    };
    await expect(drain()).rejects.toThrow('ended without a result');
  });
});

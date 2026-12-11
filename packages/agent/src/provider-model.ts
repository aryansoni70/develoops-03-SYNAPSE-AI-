/**
 * provider-model.ts - AiProvider → LanguageModelV4 adapter.
 *
 * Wraps an `AiProvider` as an AI SDK v7 `LanguageModelV4` so consumers can
 * call `streamText`/`generateText` against any `AiProvider` implementation
 * (FakeProvider in tests, AiSdkProvider live).
 *
 * Direction: SDK v4 prompt → CompletionRequest → provider.complete/stream
 *            CompletionResult → SDK v4 generate/stream result
 *
 * The finish-reason mapping here is the inverse of `mapStopReason` in
 * provider.ts (that one goes SDK → our StopReason; this goes ours → SDK).
 *
 * Ported from Aceraa; added: provider `reasoning` events become `reasoning-start/delta/end`
 * stream parts, so the agent turn can show the model's thinking as a "Thought" row.
 */

import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4Content,
  LanguageModelV4CustomPart,
  LanguageModelV4FilePart,
  LanguageModelV4FinishReason,
  LanguageModelV4FunctionTool,
  LanguageModelV4GenerateResult,
  LanguageModelV4ReasoningFilePart,
  LanguageModelV4ReasoningPart,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
  LanguageModelV4TextPart,
  LanguageModelV4ToolApprovalResponsePart,
  LanguageModelV4ToolCall,
  LanguageModelV4ToolCallPart,
  LanguageModelV4ToolResultPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider';
import type {
  AiMessage,
  AiProvider,
  CompletionRequest,
  ContentBlock,
  StopReason,
  ToolSpec,
} from './types';

export interface ProviderAsLanguageModelOptions {
  /** Which agent is calling. Used for routing and logs. */
  agent: string;
  /** Provider-specific model ID. */
  model: string;
  /** Reasoning effort, forwarded to CompletionRequest.effort. */
  effort?: CompletionRequest['effort'];
}

/** Converts an `AiProvider` into an AI SDK v7 `LanguageModelV4`. */
export function providerAsLanguageModel(
  provider: AiProvider,
  opts: ProviderAsLanguageModelOptions,
): LanguageModelV4 {
  return {
    specificationVersion: 'v4',
    provider: provider.name,
    modelId: opts.model,
    supportedUrls: {},
    doGenerate: (options) => doGenerateFromProvider(provider, opts, options),
    doStream: (options) => doStreamFromProvider(provider, opts, options),
  };
}

/** Non-streaming: SDK prompt → CompletionRequest → provider.complete → SDK result. */
async function doGenerateFromProvider(
  provider: AiProvider,
  opts: ProviderAsLanguageModelOptions,
  options: LanguageModelV4CallOptions,
): Promise<LanguageModelV4GenerateResult> {
  const req = toCompletionRequest(opts, options);
  const result = await provider.complete(req);

  return {
    content: contentBlocksToV4(result.content),
    finishReason: stopReasonToV4(result.stopReason),
    usage: usageToV4(result.usage),
    providerMetadata: { sto: { costUsd: result.costUsd } },
    warnings: [],
  };
}

/** Streaming: SDK prompt → CompletionRequest → provider.stream → SDK stream parts. */
async function doStreamFromProvider(
  provider: AiProvider,
  opts: ProviderAsLanguageModelOptions,
  options: LanguageModelV4CallOptions,
): Promise<LanguageModelV4StreamResult> {
  const req = toCompletionRequest(opts, options);
  const stream = provider.stream(req);
  let textId: string | undefined;
  let hadText = false;
  let reasoningId: string | undefined;

  const readable = new ReadableStream<LanguageModelV4StreamPart>({
    async start(controller) {
      try {
        const endReasoning = () => {
          if (reasoningId) {
            controller.enqueue({ type: 'reasoning-end', id: reasoningId });
            reasoningId = undefined;
          }
        };
        for await (const event of stream) {
          if (event.type === 'reasoning') {
            if (!reasoningId) {
              reasoningId = `r${++textIdCounter}`;
              controller.enqueue({ type: 'reasoning-start', id: reasoningId });
            }
            controller.enqueue({ type: 'reasoning-delta', id: reasoningId, delta: event.text });
          } else if (event.type === 'text') {
            endReasoning();
            if (!textId) {
              textId = String(++textIdCounter);
              controller.enqueue({ type: 'text-start', id: textId });
            }
            controller.enqueue({ type: 'text-delta', id: textId, delta: event.text });
            hadText = true;
          } else if (event.type === 'done') {
            endReasoning();
            if (hadText && textId) {
              controller.enqueue({ type: 'text-end', id: textId });
            }
            for (const block of event.result.content) {
              if (block.type === 'tool_use') {
                controller.enqueue({
                  type: 'tool-call',
                  toolCallId: block.id,
                  toolName: block.name,
                  input: JSON.stringify(block.input),
                } as LanguageModelV4ToolCall);
              }
            }
            controller.enqueue({
              type: 'finish',
              usage: usageToV4(event.result.usage),
              finishReason: stopReasonToV4(event.result.stopReason),
              providerMetadata: { sto: { costUsd: event.result.costUsd } },
            });
            controller.close();
            return;
          }
        }
        // The provider's stream ended without a final result: fail instead of hanging the agent.
        controller.error(new Error('the model stream ended without a result'));
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return { stream: readable };
}

/** Monotonic counter for text part ids. */
let textIdCounter = 0;

/** SDK v4 prompt → CompletionRequest. */
function toCompletionRequest(
  opts: ProviderAsLanguageModelOptions,
  options: LanguageModelV4CallOptions,
): CompletionRequest {
  let system = '';
  const messages: AiMessage[] = [];

  for (const msg of options.prompt) {
    if (msg.role === 'system') {
      system = system ? `${system}\n${msg.content}` : msg.content;
    } else if (msg.role === 'user') {
      messages.push({ role: 'user', content: simplify(promptPartsToContentBlocks(msg.content)) });
    } else if (msg.role === 'assistant') {
      messages.push({ role: 'assistant', content: simplify(promptPartsToContentBlocks(msg.content)) });
    } else if (msg.role === 'tool') {
      // Tool messages become user messages carrying tool_result blocks.
      messages.push({ role: 'user', content: promptPartsToContentBlocks(msg.content) });
    }
  }

  return {
    agent: opts.agent,
    model: opts.model,
    system,
    messages,
    maxTokens: options.maxOutputTokens ?? 4096,
    tools: options.tools
      ? v4ToolsToSpec(options.tools.filter((t): t is LanguageModelV4FunctionTool => t.type === 'function'))
      : undefined,
    effort: opts.effort,
    signal: options.abortSignal,
  };
}

/** A message made only of text is sent as a plain string, as the rest of the codebase does. */
function simplify(blocks: ContentBlock[]): string | ContentBlock[] {
  if (blocks.length === 0 || !blocks.every((b) => b.type === 'text')) return blocks;
  return blocks.map((b) => (b.type === 'text' ? b.text : '')).join('');
}

/** All message content part types across user/assistant/tool roles. */
type MessageContentParts =
  | LanguageModelV4TextPart
  | LanguageModelV4FilePart
  | LanguageModelV4CustomPart
  | LanguageModelV4ReasoningPart
  | LanguageModelV4ReasoningFilePart
  | LanguageModelV4ToolCallPart
  | LanguageModelV4ToolResultPart
  | LanguageModelV4ToolApprovalResponsePart;

/** SDK v4 prompt parts → ContentBlock[]. */
function promptPartsToContentBlocks(parts: MessageContentParts[]): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  for (const part of parts) {
    if (part.type === 'text') {
      blocks.push({ type: 'text', text: part.text });
    } else if (part.type === 'file') {
      blocks.push(filePartToContentBlock(part));
    } else if (part.type === 'tool-call') {
      blocks.push({
        type: 'tool_use',
        id: part.toolCallId,
        name: part.toolName,
        input: part.input,
      });
    } else if (part.type === 'tool-result') {
      let content: string;
      let isError: boolean | undefined;
      const output = part.output;
      if (output.type === 'text') {
        content = output.value;
      } else if (output.type === 'json') {
        content = JSON.stringify(output.value);
      } else if (output.type === 'error-text') {
        content = output.value;
        isError = true;
      } else if (output.type === 'execution-denied') {
        content = output.reason ?? '';
        isError = true;
      } else {
        // error-json
        content = JSON.stringify(output.value);
        isError = true;
      }
      blocks.push({ type: 'tool_result', toolUseId: part.toolCallId, content, isError });
    }
    // tool-approval-response and other unrecognized parts are skipped.
  }
  return blocks;
}

/** SDK v4 file part → ContentBlock (image or pdf). */
function filePartToContentBlock(part: LanguageModelV4FilePart): ContentBlock {
  const data =
    part.data.type === 'data'
      ? typeof part.data.data === 'string'
        ? part.data.data
        : Buffer.from(part.data.data).toString('base64')
      : part.data.type === 'url'
        ? part.data.url.toString()
        : '';

  if (part.mediaType === 'application/pdf') {
    return { type: 'pdf', data };
  }
  return {
    type: 'image',
    mediaType: part.mediaType as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif',
    data,
  };
}

/** CompletionResult content blocks → SDK v4 content. */
function contentBlocksToV4(blocks: ContentBlock[]): LanguageModelV4Content[] {
  const result: LanguageModelV4Content[] = [];
  for (const block of blocks) {
    if (block.type === 'text') {
      result.push({ type: 'text', text: block.text });
    } else if (block.type === 'tool_use') {
      result.push({
        type: 'tool-call',
        toolCallId: block.id,
        toolName: block.name,
        input: JSON.stringify(block.input),
      } as LanguageModelV4ToolCall);
    } else if (block.type === 'image' || block.type === 'pdf') {
      result.push({
        type: 'file',
        mediaType: block.type === 'image' ? block.mediaType : 'application/pdf',
        data: { type: 'data', data: block.data },
      });
    }
    // opaque blocks are not interpreted as SDK output content.
  }
  return result;
}

/** SDK v4 function tools → ToolSpec[]. */
function v4ToolsToSpec(
  tools: Array<{ type: 'function'; name: string; description?: string; inputSchema: unknown }>,
): ToolSpec[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? '',
    inputSchema: tool.inputSchema as Record<string, unknown>,
  }));
}

/** StopReason → SDK v4 unified finish reason (inverse of provider.ts mapStopReason). */
function stopReasonToV4(stopReason: StopReason): LanguageModelV4FinishReason {
  switch (stopReason) {
    case 'end_turn':
      return { unified: 'stop', raw: undefined };
    case 'tool_use':
      return { unified: 'tool-calls', raw: undefined };
    case 'max_tokens':
      return { unified: 'length', raw: undefined };
    case 'refusal':
      return { unified: 'content-filter', raw: undefined };
    case 'other':
      return { unified: 'other', raw: undefined };
  }
}

/** CompletionResult usage → SDK v4 usage. */
function usageToV4(usage: { tokensIn: number; tokensOut: number }): LanguageModelV4Usage {
  return {
    inputTokens: { total: usage.tokensIn, noCache: undefined, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: usage.tokensOut, text: undefined, reasoning: undefined },
  };
}

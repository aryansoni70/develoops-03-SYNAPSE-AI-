# 05 · Agent loop

The agent loop is ported from **Aceraa** (`D:\samx\aceraa-core`), which runs a tested multi-step tool loop on the Vercel AI SDK v7 `ToolLoopAgent` against Nebius. Copy the files listed below, rename the tutor concepts to planner concepts, and keep the behaviour. Read each source file before porting it; the comments explain decisions that must survive.

Pin the same library versions as Aceraa: `ai@7.0.173`, `@ai-sdk/openai-compatible@3.0.92`, `@ai-sdk/provider@4.0.38`, `zod@4.6.7`. Do not add `@openrouter/ai-sdk-provider`: drop the OpenRouter, NIM and Groq branches; keep the `nebius` gateway only (leave the `parseModelRef` gateway list extensible).

## What to copy

### Into `packages/agent/src/` (from `aceraa-core/packages/agent/src/`)

| Source | Target | Change |
|---|---|---|
| `models.ts` (+ `models.test.ts`) | `models.ts` | Keep the registry, `parseModelRef`, `estimateCostUsd`, `supportsSchemaOutput`. Keep only Nebius registrations: `DeepSeek-V4-Pro-0813`, `DeepSeek-V4.1-Flash-1017`, `DeepSeek-V4.1-Flash-1017-fast`, `openai/gpt-oss-120b` with their prices |
| `model.ts` (+ test) | `model.ts` | Keep `languageModel(role)`, `mapNebiusReasoning`, `NEBIUS_BASE_URL`, `includeUsage: true`, the `fake` provider branch (`MockLanguageModelV4`). Roles become `agent` · `agentFallback` · `fast`, env vars `AI_MODEL_AGENT`, `AI_MODEL_AGENT_FALLBACK`, `AI_MODEL_FAST`. Default effort: agent `high`, fast `low` |
| `limiter.ts` (+ test) | `limiter.ts` | As is. Token bucket per gateway (`AI_NEBIUS_REQUESTS_PER_MINUTE`), retry with backoff on 429/5xx honouring `Retry-After`, latency profile timeouts |
| `types.ts` | `types.ts` | As is (`AiProvider`, `CompletionRequest`, `ContentBlock`…) |
| `provider.ts` (+ test) | `provider.ts` | `AiSdkProvider`: rate limit, retries, cost from registry price. Remove the PDF page rendering branch and its `pdf-pages` import |
| `provider-model.ts` (+ test) | `provider-model.ts` | As is: wraps `AiProvider` as a `LanguageModelV4`, so the agent gets limiter + retries + cost, and tests can inject a fake provider |
| `tool.ts` (+ test) | `tool.ts` | Rename `defineAceraaTool` → `defineAgentTool`. Keep: zod-parse input, emit step label, 8 s timeout, errors returned to the model as results, never thrown |
| `tutor-agent.ts` (+ test) | `planner-agent.ts` | `createPlannerAgent`. Keep stop conditions `isStepCount`, `tokenBudgetSpent`, `userInputRequested` (rename the tools: `ask_user` → `clarification`), `toolFreeFromStep`, `toolCallConcurrency: 1`, `maxRetries: 0`. Replace `questionCardShown` with `recommendationProposed` (stop after a successful `propose_plan` when the step also has text). Add nao's stuck detectors (below) |
| `tutor-turn.ts` (+ test) | `agent-turn.ts` | `buildToolSet`, `runAgentStream` (rename), `readCost`. Add a `reasoning-delta` case that forwards reasoning text to a handler (shown as the collapsible "Thought" row) |
| `stream-to-sse.ts` (+ test) | `stream-to-sse.ts` | As is, with our event names |
| `golden.ts` | `golden.ts` | Transcript grader for golden tests ([10](10-testing.md)) |
| `smoke.ts` | `smoke.ts` | Live smoke: one tool call round trip against Nebius |
| `index.ts` | `index.ts` | Re-export the above |

Do not copy: `pdf-pages.ts`, `embedder.ts`, `concept-picker.ts` (not needed).

### Into `apps/web/lib/server/agent/` (from `aceraa-core/apps/api/src/modules/chat/`)

| Source | Target | Change |
|---|---|---|
| `tutor.ts` | `run-turn.ts` | The orchestrator. Keep its five numbered stages (save pair → build input → agent loop with fallback → save reply → record run). Drop WhatsApp idempotency, attachments-as-images, guided sessions, card answering. Keep retry/edit of a text-only turn if time allows |
| `tools.ts` | `tools.ts` | `ToolContext`, `defineTool`, `toolSpecs`, `runTool` (zod-parse, step emit, error to model). Tool names come from `packages/shared/src/contracts/tool-inputs.ts` |
| `tool-registry.ts` | `tool-registry.ts` | `createPlannerTools()` returns the catalogue in [06](06-tools.md) |
| `context.ts` | `context.ts` | `buildPlannerContext` + `renderPlannerContext` (below) |
| `summary.ts` | `summary.ts` | As is: last 40 messages verbatim, older ones folded into a ≤ 2000-char summary by the fast model, refreshed every 10 messages, rule fallback |
| `trace.ts` | `trace.ts` | `TurnTrace` as is (bounded events, no tool result content) |
| `observability.ts` | `observability.ts` | `agentRecorder` writing `agent_runs` |
| `sse.ts` | — | Replace the Fastify `SseStream` with a small `ReadableStream` writer in `apps/web/lib/server/sse.ts` with the same `send(event, data)` / `comment()` / 15 s heartbeat / ignore-after-close behaviour |

### Into `apps/web/lib/streaming/` (from `aceraa-core/apps/web/src/lib/streaming/`)

`sse-parser.ts` (+ test) as is. `chat-stream.ts`: keep `streamChatMessage` (fetch POST + parser + zod-validate each event against `chatEventSchemas`), replace its API client import with plain `fetch`.

### From `aceraa-core/packages/contracts/src/chat-events.ts`

Port the pattern into `packages/shared/src/contracts/chat-events.ts`: one zod schema per SSE event, `ChatEventName`, `ChatEvent` union, `CHAT_EVENT_NAMES`. This file must stay browser-safe.

## Turn lifecycle (as in Aceraa's `tutor.ts`)

1. **Accept.** Check the employee may chat (manager or purchasing). Refuse if another turn in the conversation is `streaming` (409).
2. **Save the pair.** In one transaction insert the user message and an assistant message with `status: streaming`. Emit `message.start`.
3. **Build model input.**
   - History: last 40 messages via `historyToMessages` (merge same-role neighbours, end on assistant, describe actions of past turns with `describeActions`: "[Plan card proposed: 'Customer priority' (recommendationId …, revision 2). To change it call propose_plan with previousRecommendationId …]", "[Manager approved plan … · 3 tasks sent]", "[Chart shown: stock timeline Rau]").
   - Summary block of older turns (`summary.ts`).
   - **Context block** for this turn (below), placed in the latest user message so the system prompt stays cacheable.
   - The user's text.
4. **Budget.** Per-turn token budget 120 000 (Aceraa default); stop before the daily cap if one is configured.
5. **Run the loop.** `createPlannerAgent({ model: providerAsLanguageModel(provider, { agent: "planner", model, effort: "high" }), instructions: PROMPTS.planner.system, tools: buildToolSet(specs, executor) })`. The executor traces `tool.proposed` → `tool.started` → `tool.finished` around `runTool`. Stream handlers: `onText` → `text.delta`; `onStepStart` → insert a blank line between pre- and post-tool text; `onStepEnd` → `model_call.finished` trace + token totals.
6. **Fallback.** If the primary model throws **before any text or tool execution**, retry the turn once with `AI_MODEL_AGENT_FALLBACK` and trace `fallback.started`. After output has started, never fall back (the user would see duplicated or contradictory output).
7. **Save.** Update the assistant message with text, parts, status (`complete` | `stopped` | `error`), tokens, model. Write the `agent_runs` row and the `agent_run_events` trace. Emit `message.end`.
8. **Errors.** On abort → `stopped`, keep partial text. On failure → `error`, emit `error` with a friendly message, never the raw provider error.

## Context management

The model never gets the whole database. It gets three layers:

1. **System prompt** (static, versioned in `packages/agent/src/prompts/planner.ts` as `{ version, system }`). Role, rules, tool-use policy, output style. No data.
2. **Per-turn context block** (small, computed by code every turn, ≤ ~1 500 tokens):
   ```
   <ops_context>
   Now: 2027-03-25 09:00 (Asia/Kolkata). Signed in: Aarav Mehta (manager).
   Active disruption: Central Cable Supply paused 25 Mar–1 Apr (supplier_shutdown), recorded 08:40.
   Budget: ₹1200, spent/reserved ₹0. Default strategy: customer-priority.
   At risk: 3 orders, 24 units short, value ₹3,600. First breach: PU-216 Rahul Industries (strategic) at Rau, due 26 Mar 12:00, short 6.
   Open cards: none. Last decision: none.
   Data version: 7 (numbers above are for this version).
   Use tools for any detail. Do not compute stock or costs yourself.
   </ops_context>
   ```
3. **Tools** for everything else, with compact, paginated outputs ([06](06-tools.md#output-rules)).

Rules borrowed from nao (`apps/backend/src/agents`):
- **Tool results stay small.** Lists return at most 20 rows plus `total` and a `cursor`; the model pages if it needs more. Big results return an id (`queryId` / `chartId`) and a short preview; the UI fetches the full data by id. This is how nao's `display_chart` avoids sending rows to the model.
- **Old tool results are cleared.** When the next turn rebuilds history, only text and the `describeActions` lines are kept; raw tool results from earlier turns are not replayed (Aceraa already does this by storing text + parts, not tool results).
- **Compaction** is the summary in `summary.ts`; no extra mechanism is needed at our data size.

## Stop conditions and limits

| Limit | Value | Source |
|---|---|---|
| Max model steps per turn | 10 | Aceraa (8) + 2 for compare/chart steps |
| Tools disabled from step | 8 | Aceraa `toolFreeFromStep`: forces an answer |
| Token budget per turn | 120 000 | Aceraa |
| Tool timeout | 8 s default, 15 s for `compare_plans` | Aceraa `tool.ts` |
| Tool calls per step | 1 at a time (`toolCallConcurrency: 1`) | Aceraa: write tools must not race |
| Stop after `clarification` succeeds | yes | Aceraa `userInputRequested`, nao `hasValidClarification` |
| Stop after `propose_plan` succeeds with visible text | yes | Replaces `questionCardShown` |
| Stop on 3 consecutive steps of only invalid tool calls | yes | nao `hasRepeatedInvalidToolCalls` |
| Stop on the same tool + same input 3 times in a turn | yes | nao `MAX_IDENTICAL_TOOL_CALLS_PER_TURN` |
| Stop after 10 tool errors in a turn | yes | nao `MAX_TOOL_ERRORS_PER_TURN` |
| Step timeout / first-token timeout | 30 s / 15 s (`AI_LATENCY_PROFILE=normal`) | Aceraa limiter |

Copy the three nao detectors from `getnao/nao` `apps/backend/src/agents/stop-conditions.ts` (Apache-2.0, keep the header attribution) and adapt the types to our `ToolSet`.

## Triggers

| Trigger | Starts a run with | Where it streams |
|---|---|---|
| `chat` | The user's message | The open chat (SSE) |
| `disruption.recorded` | System message `[event] <disruption summary>. Analyse the impact and propose plans.` | The disruption's conversation (created if missing); UI polls |
| `data.changed` | Only when open draft cards became stale: `[event] <what changed>. Previous cards are stale. Re-check and propose again if needed.` | Same |
| `task.blocked` | `[event] Task T-004 blocked by Imran Khan: "<reason>". Propose an alternative.` | Same |
| `replay` | The brief's Replay button: `[event] Re-run the analysis on current data.` | Same |

Event runs use the same orchestrator with `employee = system`. Debounce `data.changed` (one run per conversation per 20 s) so a burst of edits does not start several runs.

## System prompt outline (`prompts/planner.ts`, version `planner.v1`)

1. Who you are: the disruption planner for <company>. You help an operations manager keep customer promises after supply disruptions.
2. Ground rules:
   - Every number you state must come from a tool result in this turn or the context block. Never estimate stock, cost or time yourself.
   - Read before you recommend: check the projection and options with tools first.
   - You cannot change data or send messages. You propose (`propose_plan`), and a human approves.
   - Always show at least two plans when strategies disagree, and name the trade-off in one sentence ("Saving PU-218 for Gupta Telecom costs ₹80 more and drops PU-219").
   - Respect locked orders; if a plan cannot keep one, say so first.
   - When information is missing or a choice is the manager's, ask with `clarification` (2–5 options) instead of guessing.
3. Answer style: short. Lead with the answer; then a table or chart only if it helps; then the plan cards. Use customer names with order ids. Times as "26 Mar, 12:00". Money as ₹.
4. Language: reply in the language of the user's message (Hindi, Hinglish or English).
5. Tool policy: prefer `get_risk_overview` first; use `compare_plans` for any "what should we do"; `simulate_change` for what-ifs (never edit data); `display_chart` when a timeline makes the point; `find_employees` before assigning; `draft_customer_message` for call lists.

## Approval inside the loop

The AI SDK supports tool approval (`needsApproval`). Do **not** use it for plan approval: a plan approval creates tasks and notifications for other people, needs editing, and may happen minutes later. Keep Aceraa's pattern: the tool creates a card and the turn ends; the human acts on the card through the REST API; the result is written back as a system part that the next turn sees.

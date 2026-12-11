# 09 · AI provider: Nebius

## Status

Set up and verified on 2026-12-11. The key is in `apps/web/.env.local` (gitignored, copied from `D:\samx\aceraa-core\.env`). `GET /v1/models` returned 200, and a DeepSeek V4 Pro chat call with a tool definition returned 200. Nothing in the app calls a model yet.

## Endpoint

| | |
|---|---|
| Provider | Nebius Token Factory (formerly Nebius AI Studio) |
| API | OpenAI-compatible: `/v1/chat/completions`, `/v1/embeddings`, `/v1/models` |
| Base URL | `https://api.tokenfactory.nebius.com/v1` (constant `NEBIUS_BASE_URL` in `packages/agent/src/model.ts`, as in Aceraa) |
| Auth | `Authorization: Bearer $NEBIUS_API_KEY` |
| Console / keys | https://tokenfactory.nebius.com |
| SDK | `@ai-sdk/openai-compatible` `createOpenAICompatible({ name: "nebius", baseURL, apiKey, supportsStructuredOutputs, includeUsage: true })` |

`includeUsage: true` matters: without it Nebius does not send token usage on streams and every run records 0 tokens and $0 (found in Aceraa).

## Models

| Role | Env var | Model ref | Why | Price (USD per 1M in / out) |
|---|---|---|---|---|
| Agent (planner) | `AI_MODEL_AGENT` | `nebius:deepseek-ai/DeepSeek-V4-Pro-0813` | Strongest reasoning, tools, JSON schema output; text only | 1.32 / 3.96 |
| Agent fallback | `AI_MODEL_AGENT_FALLBACK` | `nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017` | Used only if Pro fails before any output | 0.30 / 1.20 |
| Fast (summaries, CSV mapping, message drafts if moved off the agent) | `AI_MODEL_FAST` | `nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017-fast` | ~1 s answers on the fast tier | 0.60 / 2.40 |

Prices are from Aceraa's registry (`packages/agent/src/models.ts`); Nebius does not report cost per call, so cost is estimated from these.

Reasoning effort mapping (`mapNebiusReasoning`, verified in Aceraa on DeepSeek V4.1 Flash): `none` turns thinking off, `low`/`medium`/`high` accepted, no `xhigh` (maps to `high`). Planner uses `high`; summaries and mapping use `low` or `none`.

## Environment

```
AI_PROVIDER=live                    # fake = scripted MockLanguageModelV4, no network (tests, CI)
NEBIUS_API_KEY=…                    # secret
AI_MODEL_AGENT=nebius:deepseek-ai/DeepSeek-V4-Pro-0813
AI_MODEL_AGENT_FALLBACK=nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017
AI_MODEL_FAST=nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017-fast
AI_LATENCY_PROFILE=normal           # 30 s step / 15 s first token. "slow" = 90 s / 45 s
AI_NEBIUS_REQUESTS_PER_MINUTE=60    # token bucket in limiter.ts
```

- Local: `apps/web/.env.local` (already filled).
- Vercel: Project Settings → Environment Variables, same names, for Production and Preview.
- Read only in server code. Never import model code into a `"use client"` file. Never prefix with `NEXT_PUBLIC_`.
- `model.ts` must fail with a clear message if `AI_MODEL_AGENT` is missing or the ref is not in the registry (Aceraa behaviour).

## Limits and sharing

- The same key is used by `aceraa-core`. Usage and the 60 requests/minute budget are shared between both projects. During the demo, do not run Aceraa jobs.
- One planner turn is typically 3–6 model calls. At 60 RPM that is roughly 10 turns per minute across everyone.
- 429/5xx: the limiter retries with exponential backoff and jitter and honours `Retry-After`.

## Checks

```sh
# key works and models are listed
curl -H "Authorization: Bearer $NEBIUS_API_KEY" https://api.tokenfactory.nebius.com/v1/models

# after the agent package exists: live smoke (one tool round trip), see 10-testing.md
pnpm --filter @sto/agent smoke
```

## Rules for prompts sent to Nebius

- Send only what the turn needs: the context block, the history window and tool results. No full tables, no customer contact details unless a messaging tool needs them.
- Never send the API key, cookies or other secrets in prompts or traces.
- Traces store tool inputs (cut to 300 chars) and result sizes, never result content (Aceraa's `TurnTrace` rule).

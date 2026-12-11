# 03 · Architecture

## Overview

```
Browser (Next.js client components, TanStack Query)
   │  fetch JSON  ·  POST chat → text/event-stream (SSE)
   ▼
apps/web  (Next.js 16 route handlers on Vercel Functions, Node runtime)
   ├─ app/api/...            REST for data, decisions, tasks, inbox, import
   ├─ app/api/chat/...       agent turns, streamed as SSE
   └─ lib/server/...         services: projection, planning, approvals, notifications
          │                         │
          ▼                         ▼
deterministic engine          packages/agent (ported from Aceraa)
packages/shared               ToolLoopAgent · tools · model routing · limiter · trace
 (projection, planner,              │
  scoring, validation)              ▼
          │                  Nebius Token Factory (OpenAI-compatible)
          ▼                  DeepSeek V4 Pro / V4.1 Flash
packages/db (Drizzle) ──► Postgres: Neon on Vercel · PGlite locally
```

## Monorepo layout (target)

```
apps/web/
  app/
    (auth)/login/page.tsx
    (app)/layout.tsx              rail + session check
    (app)/page.tsx                workspace: chat + brief
    (app)/brief/[id]/page.tsx
    (app)/data/[[...tab]]/page.tsx
    (app)/tasks/page.tsx
    (app)/inbox/page.tsx
    (app)/shop/[locationId]/page.tsx
    (app)/outbox/page.tsx
    (app)/runs/page.tsx
    (app)/settings/page.tsx
    api/…                         see "API surface"
  components/ui/                  Aceraa primitives (copied)
  components/shell/               rail, page scaffolding
  features/<feature>/{api,components,hooks,lib}/
  lib/server/                     server-only services (import "server-only")
  lib/streaming/                  SSE parser + chat stream client (copied from Aceraa)
packages/shared/                  pure TS: types, projection, planner, scoring, formatting, chat event contract (zod)
packages/agent/                   pure TS + AI SDK: model routing, limiter, tool wrapper, loop, turn runner, golden grader
packages/db/                      Drizzle schema, migrations, repo functions, seed, import
docs/                             these docs
licenses/                         NAO-APACHE-2.0.txt, GEIST-OFL-1.1.txt (copied from aceraa-core/licenses)
```

Dependency direction: `apps/web → packages/agent, packages/db, packages/shared`; `packages/db → packages/shared`; `packages/agent` depends on no workspace package (same rule as Aceraa: tools are injected). Client components import only `packages/shared` modules that are browser-safe (types, formatting, chat event contract), never `packages/db` or `packages/agent`.

## The boundary: engine vs agent

| Concern | Owner | Why |
|---|---|---|
| Stock over time, arrivals, cancellations, at-risk orders | `packages/shared` projection | Must be exact and instant; judges change data live |
| Feasible options and plan search per strategy | `packages/shared` planner | Exhaustive over a small set; tested |
| Priority score | `packages/shared` scoring | Transparent formula, editable weights |
| Validating an edited card | `packages/shared` + server service | Same rules as planning |
| Choosing which plan to recommend, explaining trade-offs, answering questions, drafting messages, mapping CSV columns | Agent | Language and judgement |
| Writing to operational tables | Server services, only after a human action | Safety and audit |

The agent's write tools create **drafts** (recommendation cards, chart/brief views, clarification questions). Approval, task creation and notifications happen in route handlers triggered by a human click.

## Runtime and Vercel constraints

- Route handlers run on the Node runtime (`export const runtime = "nodejs"`), never Edge (Drizzle drivers, zod, AI SDK are fine on Node).
- Chat route: `export const maxDuration = 300` (Vercel Functions with Fluid compute allow up to 300 s on Hobby, 800 s on Pro). The agent's own limits keep a turn well under that ([05](05-agent-loop.md#stop-conditions-and-limits)).
- SSE over a POST response (`ReadableStream`, `content-type: text/event-stream`, heartbeat comment every 15 s). Same contract as Aceraa.
- Background work after the response (event-triggered analysis runs, emails): `after()` from `next/server`.
- No long-lived connections for notifications: the inbox and bell use TanStack Query polling (`refetchInterval: 5000` while the tab is visible).
- Neon HTTP driver has no interactive transactions. Multi-row writes that must be atomic (approve → tasks + notifications + audit) use the Neon **WebSocket** `Pool` driver (`drizzle-orm/neon-serverless`) on Vercel, or a single SQL statement with CTEs. PGlite supports transactions locally. Choose one `db.transaction` helper in `packages/db` that works on both.

## API surface (route handlers)

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/session` · POST `/api/session` · DELETE | Current employee; demo sign-in; sign-out |
| GET | `/api/board?disruption=…&location=…&product=…` | Projection + KPIs + plans for the brief |
| GET/POST/PATCH | `/api/disruptions[/:id]` | List, record, resolve/reset |
| GET/PATCH | `/api/orders[/:id]` | List with filters; edit due, units, locked |
| GET/PATCH | `/api/options[/:id]` | Edit ETA, capacity, cost |
| GET/PATCH | `/api/{customers,suppliers,inventory,vehicles,employees}[/:id]` | Data tabs |
| PATCH | `/api/settings` | Budget, weights, default strategy |
| POST | `/api/chat/conversations` · GET list · GET `/:id` | Conversations with messages and parts |
| POST | `/api/chat/conversations/:id/messages` | **Agent turn, SSE** |
| POST | `/api/chat/conversations/:id/stop` | Abort the running turn |
| POST | `/api/recommendations/:id/edit` | Validate an edit, return new impact (no write) then save draft revision |
| POST | `/api/recommendations/:id/approve` · `/reject` | Human decision |
| GET/PATCH | `/api/tasks[/:id]` | Manager board; assignee status updates |
| GET/PATCH | `/api/notifications[/:id]` | Inbox, mark read |
| GET | `/api/outbox` | Demo emails |
| POST | `/api/import/preview` · `/api/import/commit` | CSV import |
| GET | `/api/runs[/:id]` | Agent observability |
| POST | `/api/reset` | Restore the seed scenario (demo) |

Validation: zod schemas in `packages/shared/src/contracts/*` used by both route handlers and client forms. Errors follow the existing `lib/http.ts` pattern (400 with message, 404, 500 with a generic message and a server log).

## Request flows

**Agent turn** (`POST /api/chat/conversations/:id/messages`)
1. Auth check; load conversation; reject if a turn is already streaming in it.
2. Save user message and an empty `streaming` assistant message (one transaction).
3. Build the per-turn context block from the DB (active disruption, KPIs, first breach, open cards, recent decisions) and the summary of older history.
4. Create the agent (`createPlannerAgent`) with tools bound to this request (`ToolContext`: db, employee, conversation, emit, addPart, signal).
5. Stream: `text.delta`, `step`, tool-specific events (`chart`, `recommendation`, `clarification`, `brief.update`), `message.end`.
6. Save message text, parts, status, tokens; write `agent_runs` + `agent_run_events`.
Details: [05](05-agent-loop.md).

**Approval** (`POST /api/recommendations/:id/approve`)
1. Manager only. Load the latest revision; reject if `stale` or not `draft`.
2. Re-validate every action against the current engine state.
3. Transaction: mark approved; insert `tasks` (one per action), `notifications` (one per assignee per task), `outbox` emails, `audit_log`; apply reservations (stock reserved for the linked orders).
4. `after()`: send emails through Resend if configured.
5. Append a system part to the conversation ("Approved by Aarav · 3 tasks sent") so the agent knows on the next turn.
Details: [08](08-approvals-and-notifications.md).

**Event-triggered analysis** (disruption recorded, task blocked, data changed with open drafts)
Route handler finishes the write, returns, then `after()` runs one agent turn in the disruption's conversation with a synthetic user message from the system (`[event] Central Cable Supply paused 25 Mar–1 Apr. Analyse impact and propose plans.`). The UI shows it the next time it polls the conversation, or live if the chat is open (the client polls `GET /api/chat/conversations/:id` every 2 s while a message has status `streaming`).

## Environment variables

| Var | Where | Notes |
|---|---|---|
| `DATABASE_URL` | Vercel | Neon. Empty locally → PGlite in `.pglite/` |
| `AUTH_SECRET` | both | HMAC key for the demo session cookie (32+ random chars) |
| `AI_PROVIDER` | both | `live` or `fake` |
| `NEBIUS_API_KEY`, `AI_MODEL_AGENT`, `AI_MODEL_AGENT_FALLBACK`, `AI_MODEL_FAST`, `AI_LATENCY_PROFILE`, `AI_NEBIUS_REQUESTS_PER_MINUTE` | both | [09](09-ai-provider.md) |
| `RESEND_API_KEY`, `EMAIL_FROM` | optional | Demo email. Without them emails are only recorded in the Outbox |
| `DEMO_EMAIL_OVERRIDE` | optional | Send every demo email to this address instead of seeded staff addresses |

Locally all go in `apps/web/.env.local` (gitignored). `.env.example` at the repo root lists them.

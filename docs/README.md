# Disruption Planner: design docs

This folder is the full design for the PS-03 prototype. A build agent should be able to build the product from these docs alone, in the order given by [11-build-plan.md](11-build-plan.md).

## Ground truth

Two texts define the task. When anything here conflicts with them, they win.

1. **PS-03: Disruption Planner (Machine Learning)**, from the hackathon form, quoted in full in [01-problem-statement.md](01-problem-statement.md#ps-03-verbatim).
2. **[PS.md](../PS.md)** in this repo, "Save the Orders": the detailed brief and the demo the judges expect.

## Reading order

| # | Doc | What it answers |
|---|---|---|
| 01 | [Problem statement](01-problem-statement.md) | The supply-chain problem, the disruptions we handle, scope, demo script |
| 02 | [Product spec](02-product-spec.md) | Users, screens, features, acceptance criteria |
| 03 | [Architecture](03-architecture.md) | Monorepo, runtime, request flows, where each concern lives |
| 04 | [Data model](04-data-model.md) | Tables, seed data, CRM/CSV import |
| 05 | [Agent loop](05-agent-loop.md) | The tool loop ported from Aceraa: context, stop rules, tracing, fallback |
| 06 | [Agent tools](06-tools.md) | Every tool: input, output, read/write, who may call it |
| 07 | [Frontend](07-frontend.md) | Design system (nao light theme + Aceraa components), layouts, components |
| 08 | [Approvals, tasks and notifications](08-approvals-and-notifications.md) | Action cards, edit, approve, assignment, in-app inbox, email |
| 09 | [AI provider](09-ai-provider.md) | Nebius setup, DeepSeek models, env vars, limits |
| 10 | [Testing](10-testing.md) | Unit, tool, agent (fake model), golden, live smoke, demo checklist |
| 11 | [Build plan](11-build-plan.md) | Ordered milestones with acceptance checks: the overnight agent's to-do list |
| 12 | [End-to-end verification](12-e2e-verification.md) | Final gate: every scenario twice through the real UI, live model, real-time checks, no hardcoding |
| — | `reference/ui-walkthrough.mp4` | The visual target (90 s video, local only, gitignored). See [07](07-frontend.md#ui-reference-video-the-visual-target) |

## Decisions already made (do not reopen)

- **Stack:** TypeScript everywhere. Next.js 16 App Router (UI + API route handlers) in `apps/web`, shared logic in `packages/shared`, Drizzle + Postgres in `packages/db`. pnpm workspaces. Deploys to Vercel as one project. See [DEPLOY.md](../DEPLOY.md).
- **Database:** Neon Postgres on Vercel (`DATABASE_URL`), embedded PGlite locally when `DATABASE_URL` is empty.
- **AI:** Nebius Token Factory, DeepSeek V4 Pro as the agent model, through the Vercel AI SDK v7 `ToolLoopAgent`. The loop is ported from `D:\samx\aceraa-core` (see [05](05-agent-loop.md)).
- **Numbers come from code, words come from the model.** A deterministic engine computes stock, timing, capacity, cost and feasibility. The agent reads those results through tools, ranks options, explains trade-offs and drafts messages. It never does the arithmetic and never changes operational data without a human approval.
- **"Agent loop" means the multi-step tool loop inside one run** (model → tool → model → … → answer). A run starts on a chat message or on an event (disruption recorded, deadline/arrival/budget changed, a task reported blocked). Nothing runs on a timer.
- **Look:** match the reference video `docs/reference/ui-walkthrough.mp4` exactly. nao's **light** theme, exact tokens, plus Aceraa's component set and spacing. Chat on the left, interactive "brief" panel on the right, like nao's chat + story view. See [07](07-frontend.md).
- **Messages to staff:** in-app inbox for every logged-in employee, plus an email copy for the demo (Resend when a key is set, always recorded in an in-app Outbox). WhatsApp is out of scope.
- **Data size:** keep the seed small (the starter scenario plus customers, suppliers, staff and vehicles). The schema must support more; the seed must not grow yet.
- **Nothing hardcoded:** every number, name and decision comes from the database through the engine or tools.
- **Done means tested by use:** the prototype is finished only after every scenario in [12](12-e2e-verification.md) passes twice through the real UI.
- **Git:** never commit. Leave all changes in the working tree.

## Glossary

| Term | Meaning |
|---|---|
| Disruption | An event that removes or delays supply or capacity: supplier pause, late truck, warehouse outage, demand spike, budget cut… ([01](01-problem-statement.md#disruption-catalogue)) |
| Order / promise | A customer order with a quantity, a location and a promised time (`due`). "Pickup" in the starter |
| At risk | The projection says the order will not be filled in full by its due time |
| Projection | Time-ordered walk of stock, arrivals and orders per location and product (`pickupBoard` in the starter) |
| Option | One feasible way to get stock somewhere: warehouse transfer, backup supplier, expedite, reroute a truck, reallocate reserved stock |
| Plan | A set of actions chosen by a strategy, with the orders it saves, the orders it loses, the cost and the delivery impact |
| Recommendation card | A plan or a single action shown to the manager to approve, edit or reject |
| Task | One approved action assigned to one employee, with status (sent → acknowledged → in progress → done, or blocked) |
| Brief | The interactive right-hand panel for a disruption: KPIs, timeline chart, at-risk table, options, filters (our version of a nao "story") |
| Run | One agent loop execution, recorded with its steps, tool calls, tokens and cost |

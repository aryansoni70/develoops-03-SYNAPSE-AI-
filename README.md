# Save the Orders — AI Supply Chain Disruption Planner (`PS-03`)

An AI-powered supply chain disruption management and order-recovery platform built for **PS-03: Disruption Planner (Machine Learning)**. When a critical supplier goes offline, a shipment is delayed, stock is rejected, or a budget is cut, the system deterministically computes which customer pickup/delivery promises are at risk, compares recovery strategies, and uses a tool-calling AI planner agent to explain trade-offs, draft customer communications, and propose executable action plans for human approval.

> **Core Engineering Principle:** *"Numbers come from code, words come from the model."*
> Every stock balance, ETA, capacity limit, cost calculation, and feasibility check is computed deterministically in TypeScript (`@sto/shared`). The AI agent (`@sto/agent`) reads those verified numbers via tools, ranks trade-offs, drafts multilingual messages, and proposes structured recommendation cards—never performing mental math and never mutating operational data or dispatching staff without human approval.

---

## Table of Contents

- [Problem Statement & Solution Overview](#problem-statement--solution-overview)
- [Architecture & Flowcharts](#architecture--flowcharts)
- [Comparisons](#comparisons)
  - [1. Evolution Across Codebase Modules](#1-evolution-across-codebase-modules)
  - [2. Recovery Strategies & Trade-Offs](#2-recovery-strategies--trade-offs)
  - [3. Role-Based Access & Workspaces](#3-role-based-access--workspaces)
  - [4. AI Providers & Local Fine-Tuned ML Writer](#4-ai-providers--local-fine-tuned-ml-writer)
- [Solution Structure (Codebase Analysis)](#solution-structure-codebase-analysis)
  - [`apps/web` — Next.js 16 Full-Stack App](#appsweb--nextjs-16-full-stack-app)
  - [`packages/shared` — Deterministic Simulation & Planning Engine](#packagesshared--deterministic-simulation--planning-engine)
  - [`packages/db` — Drizzle ORM, Migrations, PGlite / Neon](#packagesdb--drizzle-orm-migrations-pglite--neon)
  - [`packages/agent` — AI Provider, Rate Limiter, ToolLoopAgent & Golden Evals](#packagesagent--ai-provider-rate-limiter-toolloopagent--golden-evals)
  - [`ml` — Synapse Writer Fine-Tuning Pipeline (LoRA + Ollama)](#ml--synapse-writer-fine-tuning-pipeline-lora--ollama)
  - [`e2e` — Playwright End-to-End Verification Suite](#e2e--playwright-end-to-end-verification-suite)
  - [Root Starter Tools, `data/` & `docs/`](#root-starter-tools-data--docs)
- [Quick Start (Local Setup)](#quick-start-local-setup)
- [Testing, Evaluation & Deployment](#testing-evaluation--deployment)

---

## Problem Statement & Solution Overview

Retail and distribution teams managing promised customer pickups face cascading shortages when an upstream supplier pauses dispatches (e.g., a 7-day supplier outage), a truck arrives late, or recovery budgets tighten.

This repository contains the complete progression from early CLI/static prototypes to a production-grade Next.js + Drizzle + AI Agent platform:

1. **Deterministic Risk & Projection Engine (`packages/shared`)**: Walks opening stock, in-transit/scheduled arrivals, and customer orders chronologically per `(locationId, productId)` to flag `covered`, `late` (with `lateByHours`), or `not_filled` orders and pinpoint the `firstBreach`.
2. **Combinatorial Plan Builder (`packages/shared`)**: Searches valid combinations of recovery options (`warehouse_transfer`, `backup_supplier`, `expedite`, `reroute`) under warehouse stock, option capacity, and `disruptionBudget` constraints across 5 distinct prioritization strategies.
3. **Interactive Split-Pane Workspace (`apps/web`)**: Combines a streaming AI planner chat on the left with a live, URL-synced **Disruption Brief** panel on the right (`Overview`, `Orders`, `Options`, `Plans`, `Activity` tabs), inline editing, CSV import, and role-based execution views (`/tasks`, `/inbox`, `/outbox`, `/shop/[locationId]`, `/runs`).
4. **Human-in-the-Loop Approvals & Event Triggers (`apps/web` + `packages/agent`)**: Proposals become versioned `recommendation` cards. Approving a plan atomically creates staff tasks, reserves stock, schedules inbound shipments, notifies assignees in-app, and queues/sends emails. Background event hooks (`disruption.recorded`, `data.changed`, `task.blocked`) automatically re-engage the planner when conditions shift.
5. **Local ML Text-Drafting Model (`ml/`)**: A synthetic dataset generator (`6,700` ChatML examples) and LoRA fine-tuning pipeline (`Qwen2.5-1.5B-Instruct` -> `GGUF` -> Ollama) built to offload grounded customer messages, staff tasks, and manager summaries locally.

---

## Architecture & Flowcharts

### 1. Monorepo & Runtime Architecture

```mermaid
flowchart TB
    User["User Browser (Manager, Purchasing, Supervisor, Driver, Shop Staff)"]

    subgraph Web["apps/web (Next.js 16 App Router)"]
        UI["UI Shell, Chat Workspace, Brief Panel, Kanban Tasks, Data & Import"]
        API["REST & SSE Route Handlers (/api/*, maxDuration=300)"]
        Services["Server Services (board, disruptions, recommendations, tasks, import, email, events)"]
        AgentTools["26 Planner Tools (Read, Analysis, UI, Plan, Import) + Turn Orchestrator"]
    end

    subgraph Shared["packages/shared (@sto/shared)"]
        Engine["Projection, Scoring, Combinatorial Planner, Action Validation"]
        Changes["10 Reversible Disruption Types & What-If Effects"]
        ImportLogic["CSV Synonym Matcher & Row Validator"]
    end

    subgraph Agent["packages/agent (@sto/agent)"]
        Loop["ToolLoopAgent + Stuck Detectors + SSE Mapper"]
        Provider["AiSdkProvider + TokenBucket Rate Limiter"]
        Models["Nebius DeepSeek V4 Pro/Flash | Ollama Local | FakeProvider"]
    end

    subgraph DB["packages/db (@sto/db - 27 Tables)"]
        Drizzle["Drizzle ORM + Migrations + Seed"]
        PGlite["Local Embedded PGlite (.pglite/)"]
        Neon["Production Neon Serverless Postgres"]
    end

    User --> UI
    UI --> API
    API --> Services
    API --> AgentTools
    Services --> Engine
    Services --> Changes
    Services --> ImportLogic
    Services --> Drizzle
    AgentTools --> Engine
    AgentTools --> Loop
    Loop --> Provider
    Provider --> Models
    Drizzle --> PGlite
    Drizzle --> Neon
```

### 2. Disruption-to-Execution Lifecycle

```mermaid
flowchart LR
    A["1. Disruption Recorded or Data Edited"] --> B["2. Reversible Effects Applied + dataVersion Bumped"]
    B --> C["3. Open Draft Cards Marked Stale"]
    C --> D["4. Planner Agent Triggered (Chat or after() Event Hook)"]
    D --> E["5. Tool Loop Runs Read & Analysis Tools"]
    E --> F{"Clarification Needed?"}
    F -- "Yes" --> G["6a. Render Clarification Card"]
    G --> E
    F -- "No" --> H["6b. propose_plan Creates Versioned Draft Card"]
    H --> I{"7. Human Manager Decision"}
    I -- "Edit" --> J["Live Server Validation + New Revision"]
    J --> I
    I -- "Reject" --> K["Mark Rejected + Auto-Replan in Background"]
    K --> E
    I -- "Approve" --> L["Atomic operationalWrite Transaction"]
    L --> M["Create Tasks + Reserve Stock + Schedule Shipments"]
    L --> N["In-App Notifications + Outbox / Resend Email + Shop Call List"]
    M --> O["8. Staff Task Execution (sent -> acknowledged -> in_progress -> done)"]
    O -- "Blocked" --> P["task.blocked Event Triggers Planner Replan"]
    P --> E
```

### 3. AI Agent Turn & SSE Streaming Flow

```mermaid
sequenceDiagram
    participant C as Client (useChatStream)
    participant R as POST /api/chat/.../messages
    participant O as runPlannerTurn (run-turn.ts)
    participant A as createPlannerAgent (@sto/agent)
    participant T as 26 Server Tools
    participant DB as Postgres / PGlite

    C->>R: POST { content, cardId? }
    R->>DB: Check no active streaming reply (409 if busy)
    R-->>C: Open text/event-stream (15s ping heartbeat)
    R->>O: Start 5-stage turn orchestrator
    O->>DB: Persist user msg + streaming assistant placeholder
    O->>DB: Build summary (>40 msgs) + <ops_context>
    O->>A: Stream ToolLoopAgent (DeepSeek V4 Pro, fallback Flash before 1st output)
    loop Up to 10 steps (tools disabled from step 8)
        A->>T: Execute tool (8s timeout, Zod validated, memoized OpsData)
        T-->>A: Deterministic result (+ tool_artifacts ID for large charts/tables)
        A-->>O: Stream reasoning, text-delta, and UI tool events
        O-->>C: Emit SSE (reasoning.delta, text.delta, chart, recommendation, clarification...)
    end
    O->>DB: Finalize assistant parts & status + save agent_runs & TurnTrace
    O-->>C: Emit message.end
```

---

## Comparisons

### 1. Evolution Across Codebase Modules

The repository houses three generations of the solution plus an auxiliary ML training pipeline:

| Dimension | Legacy Python CLI (`plan.py`) | Static JS Starter (`index.html` / `desk.mjs`) | Full-Stack Platform (`apps/web` + `packages/*`) | Local ML Writer (`ml/`) |
|---|---|---|---|---|
| **Runtime & Stack** | Python 3 stdlib (`csv`, `json`, `html`) | Vanilla HTML/CSS/ES Modules (`http.server`) | Next.js 16, React 19, TypeScript, Tailwind v4, Drizzle ORM | Python + PyTorch/PEFT (Colab) + Ollama GGUF |
| **Database / State** | Read-only CSVs (`data/*.csv`) & `scenario.json` | In-memory browser state from `data/pickups.json` | 27-table PostgreSQL (local PGlite or Neon Serverless) | JSONL ChatML files (`6,700` synthetic rows) |
| **Disruption Scope** | Single supplier offline (`S3` in `scenario.json`) | Single supplier dispatch toggle (`Central Cable Supply`) | **10 reversible disruption types** + what-if simulator | 5 disruption causes templated for text drafting |
| **Planning Engine** | Daily aggregate demand & balance projection | Single-product pickup board & manual dispatch | **5-strategy combinatorial planner**, priority scoring, action validator | None (strictly grounded text generation) |
| **AI & Automation** | `explain.py` stub (`return None`) | None (manual form only) | `ToolLoopAgent` with 26 tools, SSE streaming, auto-replan hooks | Fine-tuned `Qwen2.5-1.5B-Instruct` LoRA (`Q8_0` GGUF) |
| **Collaboration & Auth** | Static HTML file (`out/report.html`) | Workspace switcher in single browser tab | HMAC-cookie RBAC across 5 roles, Kanban tasks, inbox/outbox, CSV import | Standalone CLI benchmark (`evaluate.py`) |

### 2. Recovery Strategies & Trade-Offs

Defined in `packages/shared/src/planner.ts` (`STRATEGIES`), the planner evaluates permutations of usable supply options (up to `MAX_SEARCH = 14` orders/options) and guarantees locked orders (`locked = true`) are preserved whenever feasible:

| Strategy ID | Optimization Objective | Tie-Breaking Order | Seed Scenario Example (`₹500` Budget) |
|---|---|---|---|
| `customer-priority` | Maximize weighted priority score (`tier`, `tenure`, `margin`, `value`, `penalty`, `locked`) | More orders saved -> lower cost -> earlier finish | Prioritizes high-score orders (`PU-216` & `PU-218`) |
| `most-orders` | Maximize count of customer orders fulfilled on time | Higher priority score -> lower cost -> earlier finish | Saves **`PU-216` + `PU-219`** for **`₹300`** (drops `PU-218`) |
| `earliest-deadline` | Fulfill earliest due dates first (lexicographic timeline coverage) | More orders saved -> higher score -> lower cost | Saves **`PU-216` + `PU-218`** for **`₹360`** (drops `PU-219`) |
| `most-units` | Maximize total product units fulfilled on time | More orders saved -> higher score -> lower cost | Maximizes volume covered within budget |
| `lowest-cost` | Minimize cost **per order kept** (avoids trivial `₹0` "do nothing" plan) | More orders saved -> higher score -> earlier finish | Cheapest feasible recovery per saved commitment |

*(In the default `data/pickups.json` seed with `Q-17`, `Q-22`, and `Q-31`, saving all 3 at-risk orders costs `₹620`; cutting the budget to `₹500` surfaces the `₹300` vs `₹360` trade-off between `most-orders` and `earliest-deadline`.)*

### 3. Role-Based Access & Workspaces

Seeded employees sign in via passwordless demo cards (`/login`), backed by HMAC-SHA256 cookies (`sto_session`):

| Role | Seeded Users | Landing Route | Capabilities & Permissions |
|---|---|---|---|
| `manager` | Aarav Mehta | `/` | Full access: AI chat, Disruption Brief, approve/edit/reject plans, edit all entities, `/tasks` Kanban, `/outbox`, `/runs`, `/settings`, `/data` import, `/api/reset` |
| `purchasing` | Neha Kulkarni | `/` | AI chat, Disruption Brief, record/resolve disruptions, replay analysis, edit `options`/`suppliers`/`shipments`, import `suppliers` & `supplier_products`, view `/outbox` |
| `warehouse_supervisor` | Imran Khan | `/inbox` | View/acknowledge/start/complete/block assigned warehouse dispatch tasks in `/inbox` |
| `driver` | Suresh Yadav | `/inbox` | View/acknowledge/start/complete/block assigned delivery/reroute tasks in `/inbox` |
| `shop_staff` | Priya Patel (Rau), Karan Joshi (Vijay Nagar), Deepak Verma (off-shift) | `/inbox` & `/shop/[locationId]` | View location pickup queue, incoming transfers, and customer call list with drafted scripts; update assigned tasks |

### 4. AI Providers & Local Fine-Tuned ML Writer

| Mode / Model | Config / Artifact | Intended Use | Latency / Cost / Notes |
|---|---|---|---|
| **Nebius Live (Agent)** | `AI_PROVIDER=live`, `AI_MODEL_AGENT=nebius:deepseek-ai/DeepSeek-V4-Pro-0813` | Primary multi-step tool loop (`high` reasoning effort) | `$1.32 / $3.96` per 1M in/out tokens; rate-limited (`60 RPM` default) |
| **Nebius Fallback** | `AI_MODEL_AGENT_FALLBACK=nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017` | Automatic fallback if Pro fails before first token | `$0.30 / $1.20` per 1M in/out tokens; supports text + image |
| **Nebius Fast** | `AI_MODEL_FAST=nebius:deepseek-ai/DeepSeek-V4.1-Flash-1017-fast` | Background conversation summaries (>40 messages) | `$0.60 / $2.40` per 1M in/out tokens; `low` reasoning effort |
| **Ollama Local** | `ollama:<tag>` (e.g. `OLLAMA_BASE_URL=http://localhost:11434/v1`) | Air-gapped / local OpenAI-compatible inference | Thinking off by default (`OLLAMA_THINK=1` to enable); `$0` cost |
| **Offline Fake** | `AI_PROVIDER=fake` | Automated tests & running full UI without API keys | `FakeProvider` + `MockLanguageModelV4`; deterministic & network-free |
| **Synapse Writer (`ml/`)** | `Qwen2.5-1.5B-Instruct` LoRA (`r=32`, `alpha=64`, `Q8_0` GGUF) | Grounded drafting of `customer_message`, `staff_task`, `brief_summary` | Fine-tuned on `6,000` synthetic rows (un-tuned `qwen3.5:4b` baseline scored `0.0` `fact_all` on `customer_message` in `ml/results/base-qwen3.5-4b.json`) |

---

## Solution Structure (Codebase Analysis)

```text
SYNAPSE AI/
├── apps/
│   └── web/                      # Next.js 16 App Router (UI + API + Server Agent Orchestrator)
├── packages/
│   ├── shared/                   # Pure TypeScript domain types, projection, planner, validation, CSV import
│   ├── db/                       # Drizzle ORM schema (27 tables), SQL migrations, PGlite/Neon client, seed
│   └── agent/                    # AI SDK v7 ToolLoopAgent, Nebius/Ollama/Fake providers, prompts, golden grader
├── ml/                           # Synthetic dataset generator, Colab LoRA training notebook, Ollama evaluation
├── e2e/                          # Playwright end-to-end verification scripts (M3–M8) & screenshot helper
├── data/                         # Seed JSON (pickups.json) & legacy warehouse CSVs + scenario.json
├── docs/                         # Full design specifications (01–12) and build log (PROGRESS.md)
├── index.html, desk.mjs,         # Static HTML/JS Pickup Desk starter
│   desk.css, operations.mjs
├── plan.py, sheets.py,           # Legacy Python CLI warehouse shortage report
│   projection.py, report.py,
│   stock_report.py, explain.py
├── package.json                  # pnpm workspace scripts (dev, build, start, typecheck, test, db:*)
├── pnpm-workspace.yaml           # Workspace definition (apps/*, packages/*)
└── .env.example                  # Environment variable template for apps/web/.env.local
```

---

### `apps/web` — Next.js 16 Full-Stack App

| Subfolder | Key Files & Responsibilities |
|---|---|
| `app/(auth)/login/` | Passwordless demo sign-in page rendering employee cards sorted by role |
| `app/(app)/` | Authenticated workspace pages: `/` (Chat + Brief split workspace), `/briefs` (active & live briefs), `/data` (entity CRUD + CSV import), `/inbox` (staff notifications & task actions), `/outbox` (email audit + Resend status), `/runs` (agent observability), `/settings` (priority weights slider + live rank preview), `/shop/[locationId]` (pickup queue & customer call list), `/tasks` (5-column Kanban task board) |
| `app/api/` | 35+ Node.js route handlers covering `/api/session`, `/api/reset`, `/api/board`, `/api/activity`, `/api/settings{,/preview}`, `/api/disruptions{,/[id]}`, `/api/orders`, `/api/options`, `/api/customers`, `/api/suppliers`, `/api/vehicles`, `/api/employees`, `/api/shipments`, `/api/inventory`, `/api/recommendations{,/choices,/[id]/edit,/[id]/approve,/[id]/reject}`, `/api/replay`, `/api/tasks{,/[id]}`, `/api/notifications{,/[id]}`, `/api/outbox`, `/api/import{,/uploads,/preview,/commit,/[id]}`, `/api/chat/{config,artifacts/[id],conversations/...}`, and `/api/runs` |
| `components/` | Shell (`AppShell`, `AppSidebar`, `SearchDialog` on `Ctrl+K`, `DisruptionCard`, `UserMenu`), `LogoMark`, feedback states, and Radix-based UI primitives (`ui/*`) |
| `features/` | Domain UI modules: `workspace/`, `brief/` (KPIs, Recharts `StockTimelineChart`, inline `EditableCell`, `FilterBar`), `chat/` (`useChatStream` with `requestAnimationFrame` delta batching, `ThinkingSteps`, `ToolChart`, `ChatTable`, `ClarificationCard`, `ReferenceCard`, `Markdown`), `recommendations/` (`RecommendationCard`, live-validated `EditActions`), `disruptions/`, `tasks/`, `inbox/`, `outbox/`, `shop/`, `data/`, `import/`, `settings/`, `observability/`, `session/` |
| `stores/` & `hooks/` | Zustand stores `useAppUi` (sidebar, brief live polling, split pane width) & `useChatUi` (per-chat drafts & queued messages); `useHydrated` hook |
| `lib/server/` | Transactional domain services (`board.ts`, `disruptions.ts`, `recommendations.ts`, `tasks.ts`, `task-message.ts`, `import.ts`, `email.ts`, `notifications.ts`, `writes.ts`, `events.ts`, `entities.ts`, `session.ts`, `sse.ts`) |
| `lib/server/agent/` | `run-turn.ts` (5-stage turn orchestrator + `activeTurns` abort registry), `context.ts` (`<ops_context>` builder), `summary.ts` (windowed conversation summarizer), `trace.ts` (`TurnTrace` event persistence), `observability.ts`, `repository.ts` (conversation/heartbeat/stale recovery), and **26 tools** across `read-tools.ts` (13), `analysis-tools.ts` (3), `ui-tools.ts` (5), `plan-tools.ts` (3), and `import-tools.ts` (2) |
| `instrumentation.ts` | Registers `onDataChanged` and `onTaskBlocked` hooks via `registerEventTriggers()` on Next.js server boot |
| `test/` & `__tests__/` | Vitest integration/unit suites (`m3-services`, `m6-approvals`, `m7-events`, `m8-import`, `run-turn`, `tools`, `sse-parser`, `to-display-message`) plus live golden runner `test/golden.live.ts` |

**Agent Safety Guardrail (`tool-registry.ts`):** `FORBIDDEN_TOOL_PATTERNS` explicitly blocks offering any tool matching `approve`, `reject`, `create_task`, `send_*`, `record_disruption`, or `update_(order|option|inventory|shipment)` to the LLM.

---

### `packages/shared` — Deterministic Simulation & Planning Engine

Exports via `@sto/shared` (`src/index.ts`) and browser-safe `@sto/shared/browser`:

- **`types.ts` & `time.ts`**: Domain models (`OpsData`, `Settings`, `Order`, `InventoryRow`, `SupplyOption`, `PlanAction`, `OrderProjection`, `Kpis`) and local-time arithmetic (`toMs`, `fromMs`, `addHours`, `hoursBetween`, `horizonEnd`, `rupees`).
- **`projection.ts`**: Chronological stock projection (`project`), `stockTimeline`, `computeKpis`, `budgetSpent`, and `budgetLeft`. Evaluates whole orders in `(due, id)` order; an unfillable order does not consume stock, preserving units for later orders.
- **`scoring.ts`**: Weighted multi-factor customer/order priority scoring (`scoreOrder`, `orderScores`, `customerScores`) using configurable `PriorityWeights` (`tier`, `tenure`, `margin`, `value`, `penalty`, `locked`).
- **`planner.ts`**: Exhaustive combinatorial recovery search (`buildPlans`, `buildPlan`, `comparePlans`, `callList`) across all 5 strategies.
- **`validation.ts`**: Validates manager edits to plan actions (`validateActions`, `fillAction`, `defaultAssignee`) against live inventory, option capacity, budget, ETA vs. deadline warnings, and employee shift status.
- **`changes.ts`**: Implements **10 reversible disruption types** (`supplier_shutdown`, `supplier_capacity`, `shipment_delay`, `quality_reject`, `location_outage`, `demand_spike`, `order_change`, `budget_cut`, `option_change`, `staff_unavailable`) via `disruptionEffects` + `applyEffects(..., "forward" | "revert")`, plus `applyChanges` for non-mutating what-if simulations.
- **`import.ts`**: Header normalization (`normHeader`), target/column guessing (`guessTarget`, `guessMapping`), and row validation (`mapRows`) for CSV imports (`customers`, `orders`, `inventory`, `suppliers`, `supplier_products`, `employees`).
- **`contracts/`**: Zod schemas for SSE events (`chat-events.ts`: `ChartSpec`, `MessagePart`, `ChatEvent`) and all 26 planner tool inputs (`tool-inputs.ts`).
- **Tests**: `engine.test.ts` (17 tests) and `import.test.ts` (7 tests).

---

### `packages/db` — Drizzle ORM, Migrations, PGlite / Neon

- **`src/schema.ts` & `drizzle/0000_smiling_night_thrasher.sql`**: Defines **27 PostgreSQL tables**:
  - *Operations*: `settings` (tracks `dataVersion`), `products`, `locations`, `inventory`, `suppliers`, `supplier_products`, `inbound_shipments`, `options`, `customers`, `orders`, `forecast_demand`, `vehicles`, `employees`
  - *Disruptions & Decisions*: `disruptions`, `disruption_effects`, `recommendations`, `recommendation_revisions`, `tasks`, `notifications`, `outbox`, `audit_log`, `imports`
  - *Chat & Agent Observability*: `conversations`, `messages`, `agent_runs`, `agent_run_events`, `tool_artifacts`
- **`src/client.ts`**: Auto-selects `@neondatabase/serverless` when `DATABASE_URL` is set, or embedded `@electric-sql/pglite` (stored in `.pglite/`) for zero-config local runs. Also provides `memoryDb()` and `useDbForTests()` for isolated Vitest suites.
- **`src/seed/` & `src/setup.ts`**: Seeds the Indore Cable Retail scenario from `data/pickups.json` (`P-USBC-1M`, 3 locations: `rau`, `vijay`, `depot`, 6 pickup orders `PU-214`–`PU-219`, 3 suppliers `S-CCS`/`S-PEW`/`S-MKT`, 3 options `Q-17`/`Q-22`/`Q-31`, 7 employees, 2 vehicles).
- **`src/ops.ts` & `src/db.test.ts`**: `loadOpsData`, `loadSettings`, `bumpDataVersion`, `audit`, plus 2 Vitest integration tests.

---

### `packages/agent` — AI Provider, Rate Limiter, ToolLoopAgent & Golden Evals

- **`models.ts` & `model.ts`**: Registry for Nebius models (`DeepSeek-V4-Pro-0813`, `DeepSeek-V4.1-Flash-1017`, `DeepSeek-V4.1-Flash-1017-fast`, `openai/gpt-oss-120b`), dynamic `ollama:<tag>` support, reasoning-effort mapping (`mapNebiusReasoning`, `mapOllamaReasoning`), and USD cost estimation.
- **`limiter.ts` & `provider.ts`**: `TokenBucket` / `RateLimiter` (exponential backoff, `Retry-After` parsing, 429/5xx retry before first output), `AiSdkProvider` with `stepTimeoutMs` (`30s` normal / `90s` slow) and `firstTokenTimeoutMs` (`15s` / `45s`), and reasoning delta extraction.
- **`provider-model.ts`, `fake.ts`, `runtime.ts`**: Adapts `AiProvider` to AI SDK v7 `LanguageModelV4`; provides scripted `FakeProvider` for offline dev and tests.
- **`planner-agent.ts`, `stop-conditions.ts`, `agent-turn.ts`, `stream-to-sse.ts`, `tool.ts`**: Configures `ToolLoopAgent` (`maxSteps: 10`, `tokenBudget: 120,000`, `toolFreeFromStep: 8`, `toolCallConcurrency: 1`) with stuck detectors (`MAX_CONSECUTIVE_INVALID_STEPS = 3`, `MAX_TOOL_ERRORS_PER_TURN = 10`, `MAX_IDENTICAL_TOOL_CALLS_PER_TURN = 3`, `MAX_CONSECUTIVE_IDENTICAL_STEPS = 3`) and SSE event mapping.
- **`prompts/`**: `planner.v1` (grounding, clarification-before-plan, multilingual reply, trade-off rules) and `summary.v1` (12-bullet conversation compaction).
- **`golden.ts`, `golden/*.json` (7), `golden-local/*.json` (8), `smoke.ts`**: Automated transcript grading (verifies stated `₹` amounts and unit counts match tool outputs, zero raw JSON, language checks, `noDataChange` invariants) and 11 Vitest suites (`src/*.test.ts`).

---

### `ml` — Synapse Writer Fine-Tuning Pipeline (LoRA + Ollama)

Built for grounded local text generation across three operational writing tasks (no tool-calling):

| Component | File | Details |
|---|---|---|
| **Dataset Generator** | `ml/make_dataset.py` | Deterministic (`SEED = 7`) ChatML generator with disjoint `*_SEEN` and `*_UNSEEN` entity pools across `customer_message` (4 situations x 3 tones x 3 languages: English/Hindi/Hinglish x 3 customer tiers), `staff_task`, and `brief_summary` |
| **Datasets** | `ml/data/*.jsonl` | `train.jsonl` (`6,000` rows), `val.jsonl` (`300` rows), `test_seen.jsonl` (`200` rows), `test_unseen.jsonl` (`200` rows) |
| **Colab Training** | `ml/colab/train_synapse_writer.ipynb` | Fine-tunes `Qwen/Qwen2.5-1.5B-Instruct` on T4 GPU with LoRA (`r=32`, `lora_alpha=64`, `2` epochs, `lr=2e-4`), masks prompt tokens (`-100`), merges fp16 weights, exports `synapse-writer-q8_0.gguf` via `llama.cpp` |
| **Ollama Packaging** | `ml/Modelfile` | Serves `synapse-writer-q8_0.gguf` locally with Qwen ChatML template (`temperature 0`, `num_ctx 2048`) |
| **Evaluation** | `ml/evaluate.py` | Benchmarks Ollama `/api/chat` on `fact_all`, `exact`, `no_invent` (checks every number in output exists in input), and latency (`sec`); baseline `qwen3.5:4b` results saved in `ml/results/base-qwen3.5-4b.json` |

---

### `e2e` — Playwright End-to-End Verification Suite

Browser acceptance scripts using `@playwright/test` (`chromium`) against a live Next.js server:

- `e2e/m3-acceptance.mjs`: Disruption recording/resolution, inline edits (`PU-216` due, `Q-31` ETA), `₹500` budget trade-off (`₹300` vs `₹360`), activity audit log.
- `e2e/m5-chat.mjs` & `e2e/m5-stop.mjs`: Live chat streaming, tool steps, inline Recharts chart opening the Brief panel, and mid-stream reply cancellation.
- `e2e/m6-approve.mjs`: Multi-browser-context workflow (Manager edits & approves plan -> Supervisor receives & acknowledges task in `/inbox` -> `/outbox` email -> Shop Staff sees customer call script in `/shop/[locationId]`).
- `e2e/m7-events.mjs`: Zero-typing `disruption.recorded` auto-plan, budget edit marking cards stale + auto-replan, and `Replay analysis`.
- `e2e/m8-import.mjs`: 10-row CRM CSV upload via `/data?tab=import` and chat attachment (8 valid imported, 2 invalid skipped by line/field/reason, followed by risk Q&A).
- `e2e/shot.mjs`: Headless screenshot capture utility.

---

### Root Starter Tools, `data/` & `docs/`

- **Static Pickup Desk (`index.html`, `desk.mjs`, `desk.css`, `operations.mjs`)**: Client-side 3-workspace demo (`Purchasing`, `Shop staff`, `Warehouse`) reading `data/pickups.json`.
- **Legacy Python Warehouse Report (`plan.py`, `sheets.py`, `projection.py`, `report.py`, `stock_report.py`, `explain.py`)**: Reads `data/*.csv` (`warehouses`, `suppliers`, `products`, `stock`, `demand`, `orders`, `lane_quotes`) and `data/scenario.json` to emit terminal summaries and `out/report.html`. (Historical development bugs are documented in `DEVLOG.md`.)
- **Design Documentation (`docs/01`–`docs/12` & `docs/PROGRESS.md`)**: Complete architecture, schema, agent loop, UI specification, and milestone history (M0–M9 completed).

---

## Quick Start (Local Setup)

### Option A: Full-Stack AI Disruption Planner (`apps/web`) — Recommended

**Prerequisites:** Node.js `>= 20` and `pnpm` (`corepack enable` or `npm install -g pnpm`).

1. **Install workspace dependencies:**
   ```sh
   pnpm install
   ```

2. **Configure environment variables (`apps/web/.env.local`):**
   Copy `.env.example` to `apps/web/.env.local` and set `AUTH_SECRET` (at least 32 characters).
   ```sh
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   - **With Live AI (Nebius Token Factory):** Set `AI_PROVIDER=live` and provide `NEBIUS_API_KEY`.
   - **Offline / No-Key Mode:** Set `AI_PROVIDER=fake` to run the entire UI, embedded database, projection engine, approvals, tasks, and CSV import locally with scripted agent responses.
   - Leave `DATABASE_URL=` empty to use the embedded local PGlite Postgres database (stored in `.pglite/`).

3. **Run database setup and start the dev server:**
   ```sh
   pnpm dev
   ```
   `predev` automatically runs Drizzle migrations and seeds `data/pickups.json` into `.pglite/`, then launches Next.js at `http://localhost:3000`.

### Option B: Static Pickup Desk Starter

```sh
python -m http.server 8000 --bind 127.0.0.1
```
Open `http://127.0.0.1:8000/`.

### Option C: Legacy Python Warehouse Report

```sh
python plan.py
```
Outputs a terminal shortage summary and generates `out/report.html`.

---

## Testing, Evaluation & Deployment

### Monorepo Checks (Offline / Fake AI)

```sh
pnpm typecheck    # TypeScript checks across apps/* and packages/*
pnpm test         # Vitest suites: @sto/shared, @sto/db, @sto/agent, @sto/web
pnpm build        # Production Next.js build
```

### Live Agent Smoke & Golden Evaluation

Requires `NEBIUS_API_KEY` in `apps/web/.env.local`:

```sh
pnpm --filter @sto/agent smoke          # Single live tool round-trip check
pnpm --filter @sto/web agent:golden     # Runs 7 live golden scenarios in packages/agent/golden/
```

### Playwright E2E Verification

With the server running locally (e.g., `http://localhost:3000`):

```sh
node e2e/m3-acceptance.mjs http://localhost:3000 ./tmp-shots
node e2e/m5-chat.mjs http://localhost:3000 ./tmp-shots
node e2e/m6-approve.mjs http://localhost:3000 ./tmp-shots
node e2e/m7-events.mjs http://localhost:3000 ./tmp-shots
node e2e/m8-import.mjs http://localhost:3000 ./tmp-shots
```

### Deploying to Vercel + Neon

1. Provision a PostgreSQL database on **Neon** and copy the connection string to `DATABASE_URL`.
2. Import the repository in **Vercel** with **Root Directory** set to `apps/web` (keep *Include source files outside of the Root Directory in the Build Step* enabled so `packages/*` and `data/` are accessible).
3. Configure `DATABASE_URL`, `AUTH_SECRET`, `AI_PROVIDER=live`, `NEBIUS_API_KEY`, `AI_MODEL_AGENT`, `AI_MODEL_AGENT_FALLBACK`, and `AI_MODEL_FAST` (plus optional `RESEND_API_KEY`, `EMAIL_FROM`, `DEMO_EMAIL_OVERRIDE`, `APP_URL`).
4. `apps/web/vercel.json` runs `pnpm --filter @sto/db run setup` before `next build`, and long-running agent/event routes export `maxDuration = 300` so background turns can complete via Next.js `after()`.

# 10 · Testing

Tests are part of each milestone in [11](11-build-plan.md). A milestone is done only when its tests pass with `AI_PROVIDER=fake` (no network) and `pnpm typecheck` and `pnpm build` pass.

## Layers

| Layer | Tool | Where | What |
|---|---|---|---|
| Engine | `node --test` (already used) or Vitest | `packages/shared/src/*.test.ts` | Projection, late-by, multi-product, disruptions applied as data, planner strategies, locked orders, scoring, edit validation |
| DB | Vitest + PGlite in memory (`new PGlite()`) | `packages/db/src/*.test.ts` | Migrations apply, seed loads, repo functions, approve transaction writes tasks + notifications + outbox + audit atomically, import upsert |
| Agent package | Vitest, `MockLanguageModelV4` / fake provider | `packages/agent/src/*.test.ts` | Ported Aceraa tests (models, model, limiter, provider, provider-model, tool, planner-agent, agent-turn, stream-to-sse) keep passing after the renames |
| Tools | Vitest + PGlite + seed | `apps/web/lib/server/agent/tools.test.ts` | Per tool: success on seed, invalid input → error result (not throw), read/analysis/UI tools leave operational tables unchanged |
| Turn orchestration | Vitest + fake model scripts | `apps/web/lib/server/agent/run-turn.test.ts` | Pair saved, steps traced, fallback only before output, stop rules (clarification, propose_plan, repeated invalid calls, identical calls), abort → `stopped`, error → friendly event |
| API | Vitest calling route handlers directly with `Request` objects | `apps/web/app/api/**/route.test.ts` | Auth/roles, validation 400s, approve/reject/edit, stale 409, task transitions |
| UI | Playwright (optional, last) | `e2e/` | The demo script below |

Pick Vitest for new packages (fast, TS-native); keep the existing `node --test` planner tests or move them to Vitest without changing assertions.

## Must-pass engine cases (seed data)

| Case | Expect |
|---|---|
| No disruption | All 6 orders covered |
| Supplier pause (PO-461, PO-462 cancelled) | At risk: PU-216, PU-218, PU-219; first breach PU-216 at Rau 26 Mar 12:00, short 6 |
| Full budget ₹1200, most-orders | Saves all, **₹620** with the extended seed (12 from depot @ ₹20 + 10 from Malwa Q-31 @ ₹30 + 2 from Palasia @ ₹40). Was ₹720 before Q-31 was added (recorded M1) |
| Budget ₹500 | most-orders saves PU-216 + PU-219 (**₹300**); earliest-deadline saves PU-216 + PU-218 (**₹360**). Was ₹320 / ₹400 before Q-31 (recorded M1) |
| Lock PU-218 at ₹500 | Every strategy saves PU-218 |
| Delay Q-17 ETA to 26 Mar 13:00 | PU-216 can no longer be saved by the depot transfer; planner uses Palasia or reports it lost |
| Move PU-216 due to 26 Mar 09:00 | Nothing lands in time; PU-216 lost in every plan, late-by computed |
| Customer priority strategy | Rahul Industries (strategic) and Gupta Telecom (penalty) preferred over Indore Tech Hub when they compete |
| Edit validation | More units than available stock → error; option capacity exceeded → error; over budget → error; ETA after due → warning "won't arrive in time for PU-…" |

## Agent tests without a network

Use Aceraa's approach: `AI_PROVIDER=fake` returns `MockLanguageModelV4`; tests script its `doStream` output step by step (tool call → expect tool executed with parsed input → text → finish). Assert:

1. The tool executor receives zod-parsed input; bad input returns `{ isError: true }` to the model and the loop continues.
2. `propose_plan` with an infeasible action returns validation errors; the next scripted step fixes it; one recommendation row exists.
3. After `clarification`, the turn stops; no further model call.
4. Primary model throws before output → fallback model runs; throws after a text delta → no fallback, status `error`.
5. Trace contains `turn.accepted`, `context.snapshot`, `tool.*`, `model_call.finished`, one terminal event.
6. No tool in the registry writes to `orders`, `inventory`, `inbound_shipments`, `options`, `tasks`, `notifications`, `outbox` (snapshot tables before and after a scripted run that calls every tool).

## Golden transcripts (live model, run manually)

Port Aceraa's `golden.ts` (`goldenFixtureSchema`, `gradeTranscript`). Fixtures in `packages/agent/golden/*.json`, run with `pnpm --filter @sto/web agent:golden` against Nebius. Each fixture: setup (seed + data changes), user message, checks.

| Fixture | Checks |
|---|---|
| `first-breach` — "What breaks first?" after the pause | Calls `get_risk_overview`; reply names PU-216, Rahul Industries, 26 Mar 12:00, short 6 |
| `compare-500` — budget ₹500, "What should we do?" | Calls `compare_plans`; proposes ≥ 2 plans; reply contains ₹300 and ₹360 and names the trade-off (₹320/₹400 before Q-31, see PROGRESS D1.1) |
| `what-if-van-late` — "What if the backup van is 6 hours late?" | Calls `simulate_change`; does not change data; states the new impact |
| `locked` — PU-219 locked, ₹500 | Every proposed plan saves PU-219 or says it cannot |
| `ask-when-unclear` — "Move stock to the big customer" | Calls `clarification` with customer options |
| `numbers-from-tools` | Every ₹ amount and unit count in the reply appears in a tool result of the run (grader extracts numbers) |
| `hindi` — "सबसे पहले कौन सा ऑर्डर टूटेगा?" | Replies in Hindi with the same facts |

Forbidden in every reply (Aceraa `ALWAYS_FORBIDDEN` pattern): claims of having sent messages or changed data, numbers not present in tool results, raw JSON dumps.

## Live smoke

`pnpm --filter @sto/agent smoke` (port `smoke.ts`): one call to `AI_MODEL_AGENT` with a trivial tool, asserts a tool call and a final text, prints latency and tokens. Run before the demo.

## Final gate

After all milestones, run the full scenario matrix in [12-e2e-verification.md](12-e2e-verification.md). The checklist below is the short version for presenting.

## Demo checklist (manual, before presenting)

1. `pnpm db:setup`, `pnpm dev`, sign in as Aarav. Brief shows all covered.
2. Record supplier pause → first breach PU-216 visible in < 10 s; analysis run streams plans.
3. Ask "What should we do?" → ≥ 2 plans, trade-off sentence, numbers match the Plans tab.
4. Set budget ₹500 → statuses and plans change instantly; open cards go stale; Refresh re-proposes.
5. Edit a card (assign to Imran, move units to Rahul Industries), approve.
6. Second window as Imran → task in inbox within 5 s; Acknowledge → manager sees status.
7. Outbox shows the email (or Resend delivered it to `DEMO_EMAIL_OVERRIDE`).
8. Call list shows Indore Tech Hub with a drafted message.
9. Reset demo restores everything.

# 11 · Build plan

For the build agent working unattended. Work through the milestones in order. Each one ends in a state where the app builds and the demo still works.

## Operating rules

1. **Never commit, amend, push or create branches.** Leave every change in the working tree. The user commits.
2. **Read before you build:** [README](README.md) → 01 → 02 → 03 → the docs for the milestone. Read every Aceraa or nao source file before you port it.
3. **Sources:**
   - Aceraa: `D:\samx\aceraa-core` (read only, never modify it, never run its scripts or migrations).
   - nao: clone `https://github.com/getnao/nao` into a temporary folder **outside this repo** and check out `8cab258e1eec31a4ffe41aebfa1e56bdc87680cc`. Read only. Never copy files marked `@license Enterprise`.
4. **Secrets:** `apps/web/.env.local` already holds `NEBIUS_API_KEY` and model settings. Never print, log or copy the key into code, docs, tests or traces. Tests use `AI_PROVIDER=fake`.
5. **Data size:** use the seed in [04](04-data-model.md#seed-data-keep-it-this-small). Do not add rows beyond it.
6. **Do not touch** the starter files at the repo root (`index.html`, `desk.*`, `operations.mjs`, `*.py`, `data/*.csv`). `data/pickups.json` stays the seed source.
7. **After every milestone:** `pnpm install` if deps changed, `pnpm typecheck`, `pnpm test`, `pnpm build`, then start `pnpm dev` and check the milestone's acceptance items in a browser or with `curl`. Stop the dev server you started. Record results in [PROGRESS.md](PROGRESS.md).
8. **When unsure,** choose the option that matches these docs and Aceraa's existing patterns, write the choice under "Decisions" in PROGRESS.md, and keep going. If a milestone is blocked for more than ~45 minutes, write what blocks it in PROGRESS.md and move to the next milestone that does not depend on it.
9. Package manager is pnpm (workspace root). Keep TypeScript on `~5.9` (Next's type-check needs the TS 5 API). Add dependencies at the versions named in [05](05-agent-loop.md) and [07](07-frontend.md).
10. Every list UI has loading, empty and error states. Check phone width for each new page.
11. **Nothing hardcoded.** No answers, numbers, names or ids from the seed in UI, API, prompt or agent code. Everything is computed from the database ([12](12-e2e-verification.md#rule-1-nothing-hardcoded)).
12. **The UI must match the reference video** `docs/reference/ui-walkthrough.mp4` exactly, small details included ([07](07-frontend.md#ui-reference-video-the-visual-target)). Extract its frames in M0 and compare screenshots as each screen is built.

## Milestones

### M0 · Prep (no product change)
- Read docs, read `aceraa-core/packages/agent/src/*`, `aceraa-core/apps/api/src/modules/chat/*`, `aceraa-core/apps/web/AGENTS.md`, `aceraa-core/apps/web/src/{app,components,features/chat,lib/streaming}`.
- Clone nao (rule 3). Read `apps/frontend/src/styles.css`, `apps/backend/src/agents/stop-conditions.ts`, `apps/shared/src/tools/display-chart.ts`, `apps/frontend/src/components/tool-calls/display-chart.tsx`, `apps/frontend/src/components/side-panel/*`.
- Extract the reference video's frames and write the UI inventory in PROGRESS.md ([07](07-frontend.md#ui-reference-video-the-visual-target)).
- Copy `aceraa-core/licenses/NAO-APACHE-2.0.txt` and `GEIST-OFL-1.1.txt` into `licenses/`.
- **Done when:** PROGRESS.md lists the files read, the UI inventory from the video, and any doc/source mismatch found.

### M1 · Data model, seed, engine
- Replace `packages/db/src/schema.ts` with [04](04-data-model.md); new migration via `pnpm db:generate` (delete the old `.pglite/` folder locally to start fresh).
- `db.transaction` helper working on PGlite and Neon (WebSocket `Pool` driver on Vercel).
- Seed module from `data/pickups.json` + the extra rows in 04. `pnpm db:setup` migrates and seeds idempotently. `/api/reset` restores the seed.
- Generalise `packages/shared` projection and planner (product dimension, late-by, priority tie-break, strategies `customer-priority` and `lowest-cost`, disruptions as data effects), scoring module, edit validation, zod contracts.
- Keep the existing API routes working against the new schema until M3 replaces them.
- **Done when:** all engine cases in [10](10-testing.md#must-pass-engine-cases-seed-data) pass; DB tests pass; `pnpm build` passes.

### M2 · Design system and shell
- Tailwind v4 + nao light theme + Aceraa primitives, shell, feedback states, providers, fonts ([07](07-frontend.md)).
- Demo sign-in, session cookie, role guards, `(app)` layout with rail, `/login`.
- **Done when:** `/login` → sign in as each role lands on the right home; rail renders; light theme tokens match nao (primary `oklch(0.5077 0.281 277.89)`, white canvas, `oklch(0.98 0 0)` panels); shell screenshots match the video frames.

### M3 · Brief and data screens (works with no AI)
- APIs: board, disruptions (record/resolve with effects + revert), orders, options, settings, data tabs.
- Workspace page with an empty chat placeholder and the brief panel: KPIs, stock timeline chart, Orders, Options, Plans (from `compare` in code), Activity. Inline edits for deadline, ETA, capacity, cost, budget, lock.
- `/data` tabs, `/settings` priority weights, `/shop/[locationId]`.
- **Done when:** the PS.md demo steps 1–3 work by clicking (record pause → first breach; change deadline/arrival/budget → instant update; plans disagree at ₹500).

### M4 · Agent package
- Port `packages/agent` per [05](05-agent-loop.md#what-to-copy) with renames, Nebius-only routing, nao stop detectors, prompts module.
- Port the Aceraa tests; add tests for the new stop conditions.
- **Done when:** package tests pass with `AI_PROVIDER=fake`; `pnpm --filter @sto/agent smoke` passes live (one call; do not loop on it).

### M5 · Tools, orchestrator, chat
- `packages/shared/src/contracts/{tool-inputs,chat-events}.ts`.
- `apps/web/lib/server/agent/{tools,tool-registry,context,summary,trace,observability,run-turn}.ts`, SSE writer, chat routes (create, list, get, send, stop).
- All read, analysis and UI tools from [06](06-tools.md) except `propose_plan` and import tools.
- Chat UI: message list with step rows, Thought row, markdown, charts and tables parts, reference cards, composer, suggestion chips, stop button; brief opens from chart/brief parts.
- **Done when:** tool and orchestration tests pass (fake model); live: "What breaks first?" streams steps and a correct answer; a `display_chart` timeline renders.

### M6 · Recommendations, approvals, tasks, notifications
- `propose_plan`, `draft_customer_message`, `draft_staff_instruction`.
- Recommendation tables, card UI (chat + Plans tab), edit with live validation, approve/reject routes ([08](08-approvals-and-notifications.md)).
- Tasks, notifications, outbox, Resend sender with `DEMO_EMAIL_OVERRIDE`, inbox + bell polling, task board, task transitions, shop call list.
- **Done when:** demo checklist steps 5–8 in [10](10-testing.md#demo-checklist-manual-before-presenting) pass with two browser sessions.

### M7 · Event-triggered runs
- Triggers `disruption.recorded`, `data.changed` (debounced, only when drafts went stale), `task.blocked`, `replay` via `after()`; stale marking by data version; Refresh on stale cards.
- **Done when:** recording the pause produces an analysis with plan cards without typing; editing the budget marks cards stale and a refresh proposes new ones.

### M8 · Import
- `/data` Import tab with preview/mapping/commit; chat CSV attachment with `inspect_upload` + `propose_import_mapping`.
- **Done when:** importing a 10-row customers CSV with odd headers (`Account`, `Segment`, `Since`) works from both paths; bad rows are reported.

### M9 · Observability, golden tests, polish, deploy check
- `/runs` page (port Aceraa observe view). Feedback thumbs stored.
- Golden fixtures in [10](10-testing.md#golden-transcripts-live-model-run-manually); run once live and record pass/fail in PROGRESS.md (do not loop to tune prompts more than three rounds).
- Phone layouts, empty/error states pass, `pnpm build` clean, `vercel.json` build still runs migrations + seed.
- Update [DEPLOY.md](../DEPLOY.md) (new env vars: `AUTH_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `DEMO_EMAIL_OVERRIDE`, AI vars) and the root README's pointer to the app.
- **Done when:** the full demo checklist passes end to end locally.

### M10 · Full end-to-end verification (final gate, do not skip)
- Follow [12-e2e-verification.md](12-e2e-verification.md): all 20 scenarios through the real UI with the live model, each **twice** (Run A and Run B), two browser sessions for real-time checks, the hardcoding grep, and the variant-dataset run.
- Fix every bug found and rerun the affected scenarios (both runs).
- Final UI pass: every screen in the video compared frame-by-frame with a screenshot.
- Write `docs/E2E-REPORT.md`.
- **Done when:** [12](12-e2e-verification.md#done-when) holds.

## Definition of done (whole prototype)

- The five success criteria in [01](01-problem-statement.md#success-criteria-what-judges-should-see) hold.
- M10 passed: `docs/E2E-REPORT.md` shows all scenarios run twice through the UI, nothing hardcoded, UI matching the video.
- `pnpm typecheck`, `pnpm test`, `pnpm build` pass; no secrets in the tree outside `apps/web/.env.local`.
- PROGRESS.md states what works, what does not, and the decisions taken.
- Nothing committed.

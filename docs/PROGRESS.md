# Build progress

Updated by the build agent after each milestone in [11-build-plan.md](11-build-plan.md). Newest entries at the top of each section.

## Status

| Milestone | Status | Checks (typecheck · test · build · manual) | Notes |
|---|---|---|---|
| M0 Prep | done | n/a (no product change) | Docs, Aceraa, nao read; video frames extracted; licences copied |
| M1 Data model, seed, engine | done | ✓ · ✓ (shared 17, db 2) · ✓ · ✓ `/api/board` on seeded PGlite | New schema + migration `0000_smiling_night_thrasher`; engine generalised; ₹620 / ₹300 vs ₹360 recorded in 10 |
| M2 Design system and shell | done | ✓ · ✓ (web 5) · ✓ · ✓ login + shell screenshots | Tailwind v4 + nao light tokens, Aceraa primitives, nao-style sidebar, demo sign-in (HMAC cookie), role homes |
| M3 Brief and data screens | done | ✓ · ✓ (web 10) · ✓ · ✓ `e2e/m3-acceptance.mjs` through the UI | APIs (board w/ filters, disruptions record/resolve with reversible effects, orders/options/customers/suppliers/inventory/vehicles/employees/shipments, settings + weight preview, activity, shop), workspace + brief panel, record dialog, /data, /settings, /shop, /briefs. First breach visible 0.24 s after Record; plans ₹300 vs ₹360 at ₹500 |
| M4 Agent package | done | ✓ · ✓ (agent 110) · ✓ · ✓ live smoke PASS (2.6 s, 834 in / 87 out tokens) | `packages/agent`: models (Nebius only), model (roles agent/agentFallback/fast), limiter, provider (+reasoning stream), provider-model (+reasoning parts), fake provider, runtime (shared limiter), tool, planner-agent + nao stuck detectors, agent-turn (+onReasoning), stream-to-sse (our events), golden grader, smoke, prompts `planner.v1` / `summary.v1` |
| M5 Tools, orchestrator, chat | done | ✓ · ✓ (web 26: tools 6, run-turn 8, display 2) · ✓ · ✓ live `e2e/m5-chat.mjs` + `e2e/m5-stop.mjs` | `tool-inputs.ts` contracts; `lib/server/agent/{tools,tool-registry,context,summary,trace,observability,repository,run-turn,ai}.ts` + 21 read/analysis/UI tools; SSE writer; chat routes (create/list/get/send/stop/feedback, artifacts, config); chat UI (steps, Thought row, markdown, chart/table parts, reference cards, clarification card, follow-up chips, stop, header). Live: "What breaks first?" first step 4.2 s, complete 9.2 s, names PU-216 short 6 (matches /api/board); stock_timeline chart renders and opens the brief filtered to its location |
| M6 Recommendations, approvals, tasks, notifications | done (live ₹500 UI run pending) | ✓ · ✓ (web 35: approvals 8, run-turn 9) · ✓ · ✓ live `e2e/m6-approve.mjs` at ₹1,200 | `propose_plan` + draft tools; plan cards (chat + Plans tab) with live-validated edit, approve/reject; tasks board, inbox + bell polling, outbox (Resend only when a key is set, else recorded), shop call list. Live: plan card in 25 s, task in the supervisor's inbox in 5.1 s, manager sees Acknowledged, email in Outbox. The ₹500 run (order dropped, call list) timed out three times on model-API connect errors; the same case is covered by a unit test (`m6-approvals.test.ts`), so rerun it through the UI when the API answers |
| M7 Event-triggered runs | done | ✓ · ✓ (web 40: events 5) · ✓ · ✓ live `e2e/m7-events.mjs` PASS | `lib/server/events.ts` (+ `instrumentation.ts`, `POST /api/replay`): `disruption.recorded`, `data.changed`, `task.blocked`, `replay` run the planner with no employee via `after()`. Live: recording the pause produced plan cards 15–43 s later with nothing typed; a budget edit staled the cards at once (Approve disabled) and the agent re-proposed ₹300 / ₹360 plans by itself after 28 s; Replay started a third run in the same chat |
| M8 Import | done | ✓ · ✓ (shared 24, agent 111, web 47: import 7) · build not run after M8 (see note) · ✓ live `e2e/m8-import.mjs` PASS | `packages/shared/src/import.ts` (targets, synonyms, row checks), `lib/server/import.ts` + `/api/import{,/uploads,/preview,/commit}`, tools `inspect_upload` / `propose_import_mapping`, `features/import/*` (Import tab, review, chat card), chat attachment upload. Live: a 10-row customers CSV with `Account, Segment, Since` and two bad rows was recognised as customers, mapped by synonym, 8 imported and 2 skipped (line, field, reason) from Data → Import and from a chat attachment (mapping card in 5 s, confirmed in the UI, "Which of the new customers have orders at risk?" answered from the imported rows) |
| M9 Observability, golden tests, polish | done (demo checklist runs in M10) | ✓ · ✓ (shared 24, agent 111, db 2, web 47) · ✓ · ✓ live golden 7/7 after 2 rounds | `/runs` (manager) + `GET /api/runs`: trigger/outcome filters, step timeline, tokens, cost, thumbs from replies. Golden: 7 fixtures in `packages/agent/golden`, live runner `pnpm --filter @sto/web agent:golden`. DEPLOY.md updated (env vars, `maxDuration`, checks) |
| M10 Full end-to-end verification | not started | | see docs/E2E-REPORT.md |

## Already in place before M0 (2026-12-11)

- pnpm monorepo: `apps/web` (Next.js 16), `packages/shared` (projection + planner + 4 tests), `packages/db` (Drizzle, PGlite locally, Neon on Vercel). Prototype desk UI and REST routes. `pnpm build` passes.
- Nebius key and model settings in `apps/web/.env.local`; DeepSeek V4 Pro verified with a tool call.

## Decisions

- **D0.1 Layout follows the video, not the ASCII sketch in 07.** The reference video is a recording of the nao web app (light theme). It shows a full-width left **sidebar** (~256 px: logo + collapse button, New chat, Search chats, Stories, Inbox; "Chats" list with relative times; promo card; user footer), not a 52 px icon rail. 07 says "where the video and these docs disagree on looks, the video wins", so the shell is a nao-style sidebar (collapsible to a rail). Our nav items: New chat, Search chats, Briefs, Inbox, Data, Tasks (+ Outbox, Runs, Settings for the manager). The promo card slot is used for the active disruption ("Record disruption" when none).
- **D0.2 No nao branding.** The video shows nao's logo, "Jaffle Shop" sample data, "GPT 6 Sol" and the "Start using your data" onboarding promo. We copy the layout and style only; logo is our own simple mark, the model label reads from the configured model, the promo card holds our own content.
- **D0.3 Brief panel = nao story side panel.** Header in the video: close ✕, title, refresh, view/edit/code icon group, "Live story" toggle (pill with border), thumbs up/down, share, more. 02 says view/edit/code toggles are not needed; we keep ✕, title, `Live` toggle, Replay (refresh icon), Share, and add our tabs (Overview · Orders · Options · Plans · Activity) under the header.
- **D0.4 Chat header** like the video: conversation title (truncated, muted) on the left; right side pill buttons "Disruption" (like "About Jaffle Shop"), info icon, "Share chat", and a "Brief" pill (like "Overview 1 ⌄") that opens the side panel.

- **D1.1 Q-31 destinations** are not given in 04; set to `["rau","vijay"]` like the other options. With Q-31 the full rescue is ₹620 and the ₹500 trade-off is most-orders PU-216+PU-219 ₹300 vs earliest-deadline PU-216+PU-218 ₹360 (tests and doc 10 updated deliberately).
- **D1.2 Lowest-cost strategy** = lowest cost *per order kept* (then more orders), keeping locked orders. Plain "lowest total cost" would always pick "do nothing" (₹0).
- **D1.3 Extra columns** beyond 04 (schema supports more): `inbound_shipments.option_id` + `cost` (capacity and budget accounting for approved actions), `options.shipment_id` (reroutes), `settings.data_version` (stale detection), `disruptions.note` + `brief_summary`, `tasks.kind/shipment_id/order_ids`, `imports.content/conversation_id`, `agent_runs.output`, and a `tool_artifacts` table for big tool outputs (timelines) returned to the model as an id + preview (nao pattern).
- **D1.4 PO-462** stays `scheduled` (the pause must cancel it per the must-pass case), so the truck `MP09-CD-5678` is `in_transit` carrying it but no reroute option is seeded (04 lists only Q-17, Q-22, Q-31). Reroute actions are supported by the engine via `options.kind = reroute` + `shipment_id`.
- **D1.5 Late-by** = first arrival after `due` (within the horizon) at which the stock left for the order plus later arrivals at that location would cover it, ignoring later orders. `state`: covered · late (late-by known) · not_filled.
- **D1.6 Allocation** inside the plan search tries every ordering of the usable options (≤ 5 options, ≤ 20 000 allocations) and keeps the cheapest, then verifies by re-running the projection.
- **D1.7 Tests** moved to Vitest (`pnpm -r test`). Seed facts live only in `packages/db/src/seed/seed-data.ts` (built from `data/pickups.json`); engine tests import it relatively.
- **D1.8** `pnpm --filter @sto/db setup` ran pnpm's built-in `setup`; scripts now use `run setup`.

- **D2.1 Shell**: Aceraa's `app-sidebar` (already nao-derived) ported with our nav: New chat, Search chats, Briefs, Inbox (unread count), Data, Tasks, More (Outbox, Agent runs, Settings). Staff roles see Inbox (+ Shop for shop staff) only. The promo card slot shows the active disruption ("Open brief →") or "Record disruption →".
- **D2.2 Session**: `sto_session = <employeeId>.<HMAC-SHA256>`; `AUTH_SECRET` generated into `apps/web/.env.local` (not printed) and listed in `.env.example`. Staff roles are redirected from `/` to `/inbox`.
- **D2.3** `.next/types` removed from the web tsconfig include: stale dev types broke `pnpm typecheck`; `next build` still type-checks routes. Next dev indicator disabled (it overlapped the avatar).

- **D3.1 Operational writes** go through `lib/server/writes.ts#operationalWrite`: one transaction, bump `settings.data_version`, mark every `draft` recommendation `stale`, audit row, then an `onDataChanged` hook (M7 registers the `data.changed` trigger there).
- **D3.2 Entity API** is one table-driven service (`lib/server/entities.ts`) with a zod patch schema per table and role list; route files are one-liners. Inventory ids are `locationId:productId`. Extra `/api/shipments` tab (needed to edit PO ETAs) and `/api/settings/preview` (live slider preview, no write).
- **D3.3 Brief URL**: `/?brief=<disruptionId|board>&tab=&location=&product=&tier=&from=&to=&c=<conversation>`. `brief=board` is the live brief without a disruption. Live toggle = 5 s polling + invalidation after every mutation.
- **D3.4 Replay** in M3 recomputes the brief; M7 turns it into a `replay` agent run.
- **D3.5 Shop call list** before M6 = at-risk orders at the location (with earliest coverable time); M6 adds calls from approved plans.
- **D3.6 Chart colours** follow the video (bars `--chart-1` teal, line `--chart-2` orange) rather than 07's `--chart-8`; red bars where an order is short.
- **D3.7 Suggestions** on the home screen are built from data (half the current budget rounded to ₹100, first usable backup option's name), not fixed strings.
- **D4.1 Tests** ported from Jest to Vitest (`vi.fn`, explicit imports). PDF tests replaced by "refuses PDF when the model cannot read it" (no `pdf-pages`).
- **D4.2 Tool errors**: our executor returns `{ content, isError }` (Aceraa) instead of throwing, so nao's detectors were adapted to count `isError` outputs as errors and executor `"invalid input"` results as invalid calls.
- **D4.3 `recommendationProposed`** stops only when the `propose_plan` step also has text (doc 05); a textless card lets the model explain it next step. `suggest_follow_ups` uses nao's `hasFollowUpsWithText`.
- **D4.4 Reasoning**: `AiSdkProvider.stream` reads `fullStream` and yields `{type:"reasoning"}`; reasoning counts as first output (stops the first-token timer and the pre-output retry).
- **D4.5 `runtime.ts`** (new): one `AiSdkProvider` + `RateLimiter` per process (`AI_NEBIUS_REQUESTS_PER_MINUTE`), `modelForRole(role)` returns the provider-backed LanguageModel with the role's effort.
- **D4.6 Smoke** reads `apps/web/.env.local` via `process.loadEnvFile` and prints only status, latency and token counts.
- **D4.7 Prompt examples** use placeholders, not seed names, so the hardcoding grep in 12 stays clean.
- **D5.1 Conversation visibility.** Plain chats belong to the employee who started them; conversations with a `disruptionId` (event runs, M7) are shared by every planner (manager, purchasing). Chat needs a workspace role.
- **D5.2 Stop.** In-process registry `activeTurns` (messageId → AbortController) plus the client closing its fetch; if no process here owns the reply, the stop route closes it only when its 15 s heartbeat is stale (Aceraa's `failStaleStreams`). Replaces Aceraa's cross-instance event bus, which a serverless Next app does not have.
- **D5.3 Tool data.** Tools load `OpsData` once per turn (`ToolContext.data()`, memoised); they never write operational rows. Big outputs go to `tool_artifacts` (`stock_timeline`, `plan_comparison`, `table`), the model gets an id + preview, the UI fetches `/api/chat/artifacts/:id`.
- **D5.4 Charts open the brief.** A `chart` event opens the brief (Overview, filtered to the timeline's location/product); `brief.update` opens the brief on its tab. The chart is also drawn inline (nao display_chart) with an "Open in brief ↗" action.
- **D5.5 Step parts** carry `status` (running → done/error), updated in place, so a reloaded reply shows failed tool calls. The "Thought" row stores reasoning as `reasoning` parts.
- **D5.6 Event messages** are stored with role `system` and an `event` part; history sends them to the model as user turns (the API needs alternating roles). Clarification answers carry a `clarification_response` part; a card can be answered once (409 otherwise).
- **D5.7 `inspect_upload`, `propose_import_mapping`** schemas exist in `tool-inputs.ts` but the tools are registered in M8; `propose_plan` and the two draft tools in M6 (as the build plan says). `update_brief.highlightOrderIds` is accepted but not stored (no column in 04).
- **D5.8 CSV attached in chat** is sent as text "(Attached file: name)" until M8 wires `inspect_upload`.
- **D3.8** `useDbForTests(db)` in `@sto/db` lets web service tests run on in-memory PGlite.

- **D6.1 Approval time** in the task message uses the company time zone (`localNow(settings.timezone)`), not UTC.
- **D6.2 Hydration**: the sidebar unread badge renders only after mount (`hooks/use-hydrated.ts`) because the toaster can have the count before the sidebar boundary hydrates.
- **D6.3 Call list** after approval: lost orders from an approved card appear on the destination shop's call list with the plan's drafted message (test: tight budget drops an order).

- **D7.1 Where event runs go.** `disruption.recorded` and `replay` use the disruption's conversation (created on first use, stored in `disruptions.conversation_id`, shared by planners); `data.changed` goes to the conversation each stale card lives in; `task.blocked` to the blocked task's plan conversation (else its disruption's). Replay in a plain chat runs in that chat; with nothing open it starts a new one.
- **D7.2 data.changed rules.** Fires only when the write staled open drafts, and not for the approval flow's own writes (`recommendation.*`, `task.*`) or for recording a disruption (that has its own trigger). One run per conversation per 20 s, leading edge: edits inside the window do not queue a second run (cards stay stale; the card's Refresh re-checks them in place without the model). The message names the stale card ids so the model can pass `previousRecommendationId`.
- **D7.3 Hooks on `globalThis`** (`writes.ts`, `tasks.ts`) and awaited, so a run is scheduled with `after()` while the request is alive and dev bundling cannot hide the registration. Registered once from `instrumentation.ts`; tests do not register, so they never start runs unless they ask to. A failing hook never fails a committed write.
- **D7.4 Routes that can start a run** (disruptions, settings, entity edits, task updates, replay) export `maxDuration = 300`: a serverless function must outlive the response for the run. To mention in DEPLOY.md (M9).
- **D7.5 Live chat.** A disruption chat polls every 5 s (every 2 s while a reply streams, and just after creation before the first event message), so a run started by another person, a trigger or a refresh shows up without reloading.

- **D8.1 One path.** The Import tab and the chat card both call `/api/import/{preview,commit}`; the chat path first stores the file (`/api/import/uploads`, status `pending`, tied to the conversation) and the user message carries `(Attached file: name, importId <id>)`, shown as a file chip. The agent only ever gets headers, 5 rows, the count and a guess; it proposes, the person confirms in the card, and commit writes an `[event]` message into the chat so the next turn knows.
- **D8.2 Row rules.** Rows are matched to existing ones by id, else by name (inventory and supplier products by their pair); a match is updated with only the columns the file gave, a new row gets defaults (customers: tier standard, since = today; orders: the product's price; suppliers: backup; employees: on shift). Orders and inventory accept names or ids for customer, shop and product, and the product column may be left out when there is one product. Bad rows (bad number or date, unknown name, repeated id/name) are skipped and reported by line, field and reason; the rest import in one transaction (batches of 500) and bump the data version like any edit, so open plan cards go stale. The raw file is dropped at commit.
- **D8.3 Roles.** Manager imports everything; purchasing only suppliers and supplier products. Uploads belong to their uploader (the manager can see all).
- **D8.4 Import card stop rule.** `propose_import_mapping` ends the turn only when the same step has text (like plan cards), so a card is never left without a line saying what was matched; a textless card lets the model write it next step. The composer file limit is now 5 MB, matching the API.
- **D8.5 Note on checks.** `pnpm build` was not rerun after M8 because the dev server on :3100 is in use by another session; rerun it before the final gate. Another session also edits `features/data/components/data-tabs.tsx` and once overwrote the Import tab hookup; it was re-applied.

- **D9.1 Golden runner** is a Vitest file (`apps/web/test/golden.live.ts`, own config `vitest.golden.config.ts`) so it reuses the app's aliases and a seeded in-memory PGlite; it calls `runPlannerTurn` with the live provider and wraps every tool to record what the model saw. Not part of `pnpm test`.
- **D9.2 Golden results.** Round 1 (live DeepSeek V4 Pro): 5/7. `ask-when-unclear` proposed a plan instead of asking, and `locked` stated 180 and 540 that no tool returned (own arithmetic). Prompt `planner.v1` got two rules (ambiguous references → look up then `clarification`, never `propose_plan` first; no own sums). Round 2 on those two: both pass. Final: first-breach, compare-500, what-if-van-late, locked, ask-when-unclear, numbers-from-tools, hindi all PASS. One run each, so model variance is not measured.
- **D9.3 `/runs`** lists the newest 50 runs (all employees), manager only. Phone layouts checked for `/runs`, Data, Tasks and the brief; the full demo checklist and every empty/error state are part of the M10 pass.

## Blockers

None. Environment note: on this Windows machine the Next dev "static paths worker" can die (exit 3221225794), after which every dynamic route (`/api/chat/conversations/[id]`, `/api/recommendations/[id]`) returns 500 until `next dev` is restarted.

## UI inventory from the reference video (M0)

Frames: 1 fps, `%TEMP%/claude/.../scratchpad/ui-frames/f_NNN.png` (outside the repo). The recording is a browser at ~1.29× zoom (sidebar 330 px on screen ≈ 256 CSS px); sizes below are CSS px after dividing by 1.29.

| t (s) | Screen / state | Details | Maps to |
|---|---|---|---|
| 0–20 | **New chat home** | Sidebar `--sidebar` (oklch .99) with 1 px right border. Top row: logo 20 px + collapse icon (PanelLeft 16 px). Nav rows 32 px tall, icon 16 px + label 14 px/400, gap 10 px. "Chats" heading 14 px/500 with filter icon; chat rows 14 px, right-aligned muted 12 px relative time ("1w ago"); active row `--sidebar-accent` rounded-lg; hover shows ⋮. Main: greeting 28 px/400 centered ("<Name>, what do you want to analyze?"), faint decorative brand backdrop. Composer: 660 px wide, rounded-xl, 1 px border, placeholder 14 px muted, bottom row: model chip (logo + name + chevron, muted 13 px), `+` icon, round 28 px send button (`--primary-muted` when empty, `--primary` when text). "Suggested ideas based on your data set" 15 px/500; suggestions with ↳ icon, 14 px muted. "Pinned story" / "Latest stories" 15 px/500 and 3 story cards (thumbnail, title 13 px/500 truncated, meta 11 px muted "Author • 1w ago"). | `new-chat-home.tsx`, `app-sidebar.tsx`, `chat-composer.tsx` |
| 0–20 | Sidebar footer | Promo card (gradient brand, white text, "Set up →" pill) then divider then avatar 28 px (red initials circle), name 14 px/500, email 12 px muted, settings icon. | `user-menu.tsx`; promo → active-disruption card |
| 3–5 | Composer `+` menu | Popover: "Attach file", "Story mode", "Custom story mode" items 13 px. | attach CSV |
| 18–24 | **Thinking / streaming** | User bubble right-aligned, `--muted` bg, rounded-2xl, 15 px text, max-w ~75 %. Below: "Thinking" / "Crunching" with animated brand icon + shimmer text. Composer placeholder becomes "Queue a follow-up, or steer the answer…", send button becomes a filled stop square. Chat row in sidebar shows spinner. | `thinking-steps.tsx`, `text-shimmer.tsx` |
| 24–30 | **Tool-call card + step rows** | Subagent card: rounded-lg 1 px border, title 14 px/500 with spinner while running, right "Working for 4s ↗" 12 px muted → "Worked for 18s"; italic muted 14 px description, 2-line clamp. Step rows: chevron › 12 px + "Grepped `code` in `*.md`" (code chips mono 12 px on `--muted`), right-aligned muted match count. Collapsed rows "Explored 1 search, 3 files". | `thinking-steps.tsx` (step rows) |
| 30–33 | Header | Chat title muted 14 px left; right: "About Jaffle Shop" pill (icon + 13 px), ⓘ, "Share chat" pill. | chat header |
| 33–40 | **Answer + reference card** | Answer text 15 px/24 px line-height. Story reference card: 1 px border rounded-lg, 64 px thumbnail left (story preview tilted), title 14 px/500, "Existing story" 12 px muted, ↗ on the right. Under the turn: thumbs up, thumbs down, copy, ⋯ (16 px icons, muted). | `reference-card.tsx`, `chat-message.tsx` |
| 41–45 | Settings page | Left nav (Back to app, search settings, USER/PROJECT/ORGANIZATION section labels 11 px uppercase muted). Main: cards with rows (title 14 px/500 + description 12 px muted, control on the right: switch, segmented "Light/Dark/System", select, slider with labeled stops). "Danger Zone" red text button. | `/settings` styling |
| 48–70 | **Story side panel open** | Chat column shrinks to ~520 px; panel takes the rest with 1 px left border, rounded top-left? (no: flush). Header 48 px: ✕, title 14 px/500 truncated, refresh, eye/pen/code group (eye active in a muted circle), "Live story" pill with border + switch (primary ring when highlighted), thumbs, share, edit, ⋯. Popover "Keep this story up to date / Turn on live mode…" with "Got it" + primary "Set up". Body: H1 20 px/600, paragraphs 15 px, section H2 18 px/600, chart blocks with title 14 px/500 + code/pen icons, recharts line (chart-1 teal, chart-2 orange) and bar (chart-1), legend dots 12 px muted, rotated x ticks 11 px. Placeholder card "Chart data unavailable (query: …)" muted centered in a bordered card. Overview dropdown "Overview 1 ⌄" in chat header. | `brief-panel.tsx`, `stock-timeline-chart.tsx`, `tool-chart.tsx` |
| 66–70 | Panel closing | Panel slides out right, chat recentres; loading spinner centred while switching. | transition |
| 72–90 | Second chat "hi" | Short answer, feedback row icons (thumbs/copy/⋯), new row "Just now" with dot in sidebar. | — |

Colours seen: white canvas, `oklch(.99)` sidebar, `--muted` user bubble, primary violet buttons (`#522bff`-ish), chart teal `--chart-1` and orange `--chart-2`, red avatar. All match nao light tokens in 07.

## Screenshot vs video comparisons

Screenshots: `%TEMP%/claude/.../scratchpad/shots/` (outside the repo), taken with `node e2e/shot.mjs <base> <employeeId> <path> <out>` (set `MSYS_NO_PATHCONV=1` in Git Bash).

| Video frame | Screenshot | Remaining differences |
|---|---|---|
| f_026 / f_038 / f_046 / f_049 (chat turn) | m5-streaming.png, m5-answer.png, m5-chart.png, m5-chart-brief.png | User bubble right on `--panel`, rounded-2xl, 15 px; collapsed › rows ("Thought", "Worked through N steps") 14 px with 12 px chevrons; answer 15 px/1.6; thumbs/copy/⋯ row muted 16 px icons; ↳ follow-up rows 14 px muted (like the video's suggestion rows); header title muted 14 px left, ⓘ + "Share chat" + "Brief" pills right (video: "About Jaffle Shop", ⓘ, "Share chat", "Overview 1 ⌄"); composer placeholder switches to "Queue a follow-up, or steer the answer…" and send becomes a stop square while streaming; sidebar row shows a spinner then "Just now" with a dot. Differences by design: no subagent card (we have no subagents), steps grouped into one row instead of per-tool rows with match counts; chart drawn inline as well as in the brief. |
| f_055 / f_062 (story side panel) | m3-brief-overview.png, m3-brief-plans.png | Panel header (✕, title, refresh, Live pill + switch, share, ⋯), H1 20 px/600, 15 px body, chart title 14 px/500, teal bars + orange line, legend dots 12 px muted, rotated x ticks match. Differences by design: our tabs + filter bar under the header (02), no eye/pen/code group, no thumbs in the panel header. |
| f_001 (home, sidebar) | m2-shell.png (Aarav, `/`) | Sidebar structure, spacing (p-2, rows p-[10px], 16 px icons, 14 px labels), "Chats" heading with filter icon, gradient card and user footer match. Differences by design: our logo mark, our nav items (Briefs/Data/Tasks/More), card text. Video is at ~1.29× browser zoom, so absolute pixel sizes differ by that factor. |

## Doc / source mismatches found (M0)

- 07 sketches a 52 px icon rail; the video shows a full sidebar → video wins (D0.1).
- 05 says Aceraa `models.ts` should keep `openai/gpt-oss-120b`; Aceraa registers it as `nebius:openai/gpt-oss-120b` — kept as such.
- Aceraa's `providerAsLanguageModel` only streams text, so reasoning deltas never reach `runAgentStream`. To show the "Thought" row, the ported provider also yields `{type:"reasoning"}` stream events and `provider-model.ts` forwards them as `reasoning-start/delta/end` parts.
- Aceraa `latencyProfileFromEnv` treats anything except `normal` as `slow`; kept.
- Aceraa tests use Jest; we use Vitest (10-testing) — ported tests are rewritten to Vitest syntax where needed.

## Files read (M0)

- Repo: CLAUDE.md, docs/README.md, docs/01–12, PROGRESS.md, PS.md, data/pickups.json, packages/shared/src/*, packages/db/src/*, apps/web config + lib + routes.
- Aceraa `packages/agent/src`: types, models, model, limiter, provider, provider-model, tool, tutor-agent, tutor-turn, stream-to-sse, smoke, golden, index.
- Aceraa `apps/api/src/modules/chat`: tutor.ts, tools.ts, summary.ts, trace.ts, observability.ts, sse.ts.
- Aceraa `apps/web`: AGENTS.md, package.json, lib/streaming (chat-stream, sse-parser + test). (UI components read during M2.)
- nao @ 8cab258: apps/backend/src/agents/stop-conditions.ts, apps/frontend/src/styles.css (light tokens identical to 07), component listings of side-panel and tool-calls.

# 12 · End-to-end verification (final gate)

Unit tests and screenshots are not enough. Before the prototype is called done, the build agent must **use the product through the frontend like a real manager and real staff**, in every scenario below, **twice**, with the **live model** (Nebius), and record what was typed, what came back, and whether it was right.

## Rule 1: nothing hardcoded

The product must compute everything from the data. These are bugs, not shortcuts:

- An answer, a plan, a number, a customer name or an order id written into UI, API or agent code (outside the seed and tests).
- `if (orderId === "PU-216")`, special cases for seeded suppliers, or canned replies for demo questions.
- A UI that shows a fixed KPI, chart or status instead of the API result.
- A prompt that contains seed facts (names, quantities, dates). The prompt has rules only; facts come from the context block and tools.
- Fake "sent" or "approved" states not backed by database rows.

### How to prove it

1. **Grep check:** search `apps/` and `packages/` excluding `seed`, `*.test.ts`, `golden/` and `docs/` for seed literals: `PU-2`, `PO-46`, `Q-17`, `Q-22`, `Q-31`, `Rahul`, `Gupta`, `Palasia`, `Central Cable`, `Malwa`, `Rau`, `Vijay`, `Imran`, `Aarav`, `720`, `320`, `400`. Every hit must be justified in PROGRESS.md or removed.
2. **Variant dataset run:** create a second seed variant (in a test database only, not the main seed): change opening stock, quantities, due times, prices and budget, rename two customers and one supplier. Run scenarios S1, S7, S12 on it. Every number, name and decision in the UI and in the agent's answers must follow the new data. Record both runs side by side.

## Rule 2: drive the real UI

- Use Playwright (headed or headless) on `pnpm dev` with `AI_PROVIDER=live`, at 1920×1080, plus one pass at phone width (390×844) for S1 and S12.
- Type into the composer, click buttons, edit cells, open cards. Do not call APIs directly except to verify database state afterwards.
- Use two browser contexts for real-time checks: **Manager** (Aarav) and **Staff** (Imran, Suresh or Priya depending on the scenario).
- Screenshot each important state into a temp folder outside the repo; reference the paths in the report.

## Rule 3: run every scenario twice

- **Run A:** after `POST /api/reset` (fresh seed).
- **Run B:** reset again, repeat the same steps, but phrase the chat questions differently (and in Hinglish for at least half of the scenarios).
- Both runs must reach the same correct outcome (same at-risk orders, same plan numbers for the same data). Model wording may differ; facts may not. Any difference in facts is a bug to fix, then rerun both.

## Scenario matrix

Each scenario lists the steps (UI actions), the chat questions to ask, and what must be true. "Real time" means the other browser context updates without a manual refresh (within the 5 s poll).

| # | Scenario | Steps (manager unless noted) | Ask in chat | Must be true |
|---|---|---|---|---|
| S1 | **Vendor does not deliver** (supplier pause 7 days) | Record disruption: Central Cable Supply, supplier_shutdown, 7 days | "What breaks first?" / "sabse pehle kaunsa order fail hoga?" | First breach = the earliest at-risk order with correct time and shortfall; brief KPIs match the Orders tab; analysis run started on its own with plan cards; steps visible |
| S2 | Vendor ships only half | Record supplier_capacity 50 % | "How bad is it now?" | Projection uses half quantities; at-risk set matches engine; plans recalculated |
| S3 | Inbound shipment late, then late again | Record shipment_delay +6 h on a backup route; then another +6 h | "What if the backup van is late again?" then confirm with the real change | `simulate_change` used for the question (no data change); after the real change statuses update instantly; stale cards marked |
| S4 | Quality reject at warehouse | Record quality_reject −4 units at depot | "Can we still cover Rau?" | Available stock reduced; transfer options shrink; answer matches tools |
| S5 | Demand spike: new big order | Data → Orders: add an order (or import one) due tomorrow | "Who should we prioritise now?" | New order appears in projection and plans; priority logic explained |
| S6 | Customer pulls a deadline in | Orders tab: move an order's due earlier so no option lands in time | "What happens to this order?" | Order shows late-by or not filled; plans and call list update; nothing claims it is saved |
| S7 | **Budget cut** | Settings or KPI tile: budget 1200 → 500 | "What should we do now?" | Strategies disagree; agent shows ≥ 2 plans and names the trade-off with correct ₹ |
| S8 | Backup vendor changes price/ETA | Options tab: raise Palasia cost, delay its ETA | "Is Palasia still worth it?" | Cheaper/feasible option chosen per engine; numbers match Options tab |
| S9 | Staff unavailable, task blocked | Approve a plan; as Imran click "Can't do it" with a reason; mark Deepak on shift or reassign | (event run starts by itself) | Manager gets notification in real time; agent proposes an alternative; reassigned task reaches the new assignee's inbox |
| S10 | Manager locks an order | Lock an order that a strategy would drop | "Compare plans again" | Every plan keeps it or states it cannot; locked badge visible |
| S11 | Manager rejects with reason | Reject a card: "Do not use Palasia" | (agent re-proposes) | New proposal does not use Palasia; reason in Activity and audit log |
| S12 | **Manager edits and approves** (old customer gets the stock) | Edit card: reroute/move units to Rahul Industries' order, change assignee, add note; Approve | — | Validation live while editing; after approve: tasks created with correct text, Staff context sees the task in Inbox in real time with customer id and name, Outbox has the email (and Resend delivered it if configured), shipments/reservations updated in DB, card shows task statuses |
| S13 | Staff executes | As Imran: Acknowledge → Start → Done; as Priya see incoming stock | — | Each transition reflects in the manager's card, Tasks board and brief Activity in real time; shop view shows the arrival |
| S14 | Stale card | With a draft card open, change the budget | "Refresh the plan" | Card marked stale, Approve disabled; refresh produces a new revision on new data |
| S15 | Combined pressure | Supplier pause + budget 500 + lock PU-219 + 6 h delay | "Give me the best plan and who to call" | Plan honours the lock and budget; call list names every order still slipping with drafted messages |
| S16 | Customer calls | After S12/S15 | "Draft the calls for today" | One message per slipping order, correct names, new times from the engine |
| S17 | Import then ask | Import a 10-row customers CSV with odd headers via chat attachment | "Which of the new customers have orders at risk?" | Mapping card shown and confirmed; data in DB; answer uses imported rows |
| S18 | Language | Ask S1 and S7 questions in Hindi and Hinglish | — | Replies in the same language with the same facts |
| S19 | Ambiguous request | "Send the stock to the big customer" | — | Agent asks a `clarification` with options instead of guessing |
| S20 | Reset | Reset demo | — | Seed restored, no orphan tasks/notifications from earlier runs shown |

## What to record (docs/E2E-REPORT.md)

For every scenario and run:

```
## S7 · Budget cut · Run A (2027-… local time)
Steps: …
Asked: "What should we do now?"
Agent steps: get_risk_overview → compare_plans → propose_plan ×2
Answer (verbatim, trimmed to 15 lines): …
Checks:
- [x] Plans disagree: most-orders saves …, ₹…; earliest-deadline saves …, ₹…  (matches Plans tab)
- [x] Every ₹ and unit in the answer appears in a tool result (run id …)
- [ ] … (failed: what, why, fix, rerun result)
Real time: staff context updated in 3.1 s
Screenshots: <temp paths>
Run B: same facts? yes/no (diff: …)
```

End the report with: scenarios passed (A and B), bugs found and fixed, bugs still open, the grep check result, and the variant dataset comparison.

## Done when

- All 20 scenarios pass in both runs, or each failure is fixed and rerun; anything still failing is listed in the report with the reason.
- The variant dataset run shows outputs following the data.
- The UI matches the reference video frames ([07](07-frontend.md#ui-reference-video-the-visual-target)) for every screen that appears in it.
- No commits made.

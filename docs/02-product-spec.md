# 02 · Product spec

## Roles and what they see

| Role | Signs in as (seed) | Home | Can |
|---|---|---|---|
| `manager` | Aarav Mehta, Operations manager | Workspace (chat + brief) | Everything: record disruptions, edit data, chat with the agent, approve/edit/reject, assign, reassign, cancel tasks, change priority weights |
| `purchasing` | Neha Joshi | Workspace | Record supplier events, edit supplier options, chat; cannot approve |
| `warehouse_supervisor` | Imran Khan (Indore warehouse) | Inbox | See and update own tasks; report blocked with a reason |
| `driver` | Suresh Yadav (truck MP09-AB-1234) | Inbox | See and update own tasks |
| `shop_staff` | Priya Sharma (Rau), Karan Verma (Vijay Nagar) | Inbox + Shop view | See incoming stock and orders for their location, own tasks, call list for their customers |

Demo sign-in: `/login` lists every employee as a card ("Sign in as"). A signed cookie holds the employee id. This is not real auth and the UI says so in small text. See [08](08-approvals-and-notifications.md#demo-sign-in).

## Screens

### 1. Workspace `/` (manager, purchasing)

The nao layout ([07](07-frontend.md#layout)): icon rail on the far left, chat panel, brief panel on the right. The brief panel opens when there is an active disruption or when the agent shows something.

**Chat panel**
- Header: conversation title, `Share` (copies link), `Library` (past conversations and briefs).
- Message list: user bubbles on the right; assistant turns as a sequence of collapsible **step rows** ("Checking stock at 3 locations", "Comparing 4 options"), a collapsible **Thought** row when the model returns reasoning, **reference cards** (a brief or plan the agent created, with thumbnail + "Created · v1" + open arrow, like nao's story card), **recommendation cards** inline, and the answer text in markdown with tables.
- Under each assistant turn: thumbs up/down, copy, more (retry).
- Composer: "Ask about the disruption…", attach CSV (`+`), model label "DeepSeek V4 Pro", send button. Suggestion chips when empty: "What breaks first?", "Compare plans for a ₹500 budget", "Who should we call today?", "What if the backup van is 6 hours late?".

**Brief panel** (the interactive dashboard, our version of a nao story)
- Header: close, title (disruption name), view/edit/code toggles are not needed; keep `Live` toggle (auto-refresh on data change) and `Share`.
- Filter bar: date range, location, product, customer tier.
- Tabs: **Overview** · **Orders** · **Options** · **Plans** · **Activity**.
- Overview: KPI tiles (orders at risk, units short, first breach time, value at risk, budget left), one sentence summary written by the agent with numbers from tools, **stock timeline chart** per location (bars = stock on hand by hour/day, line = cumulative demand, dashed marker at each due time, red where short), **first promise at risk** callout.
- Orders: table of orders with customer, tier, units, due, status (covered / at risk / late by N h / not filled), shortfall, priority score, lock toggle, inline deadline edit.
- Options: table of every option (warehouse transfer, backup supplier, reroute, reallocation) with source, destinations, ETA, capacity left, cost per unit; inline ETA/capacity/cost edit.
- Plans: one column per strategy: orders saved, orders lost, cost, actions, delivery impact per order, and "Same as …" when plans agree. A **trade-off strip** above compares the two most different plans in one sentence.
- Activity: decisions, tasks and their statuses, newest first.
- Bottom right: `Replay` (re-run the agent's analysis for the current data).

### 2. Data `/data`
Tabs: Inventory, Orders, Customers, Suppliers, Options, Vehicles, Employees, Disruptions, **Import**. Each is a table with search, sort, and inline edit for the fields the demo changes. Every list has loading, empty and error states.

Import: upload CSV → choose target (customers, orders, inventory, suppliers, supplier_products, employees) → column mapping preview with the first 5 rows and validation errors → import. Same path as the agent's CSV tool ([04](04-data-model.md#import)).

### 3. Tasks `/tasks` (manager)
Board with columns Sent · Acknowledged · In progress · Done · Blocked. Card: action summary, assignee, due, linked orders, last update. Manager can reassign or cancel.

### 4. Inbox `/inbox` (everyone)
List of notifications for the signed-in employee, unread first. A task notification expands to the full instruction ([08](08-approvals-and-notifications.md#task-message-format)) with buttons: **Acknowledge**, **Start**, **Done**, **Can't do it** (requires a reason → becomes `blocked`, notifies the manager, and triggers an agent re-plan suggestion). Bell with unread count in the rail on every page.

### 5. Shop view `/shop/[locationId]` (shop staff)
The starter's shop queue: today's and upcoming orders for the location with status, incoming transfers with ETA, and the call list for this shop's customers.

### 6. Outbox `/outbox` (manager)
Every email the system "sent": to, subject, body, status (`sent` via Resend, `recorded` when no key). This proves delivery in the demo without real inboxes.

### 7. Runs `/runs` (manager, optional)
Each agent run: trigger, model, steps, tool calls with durations, tokens, cost. Port of Aceraa's observe view.

### 8. Settings `/settings`
Priority weights (sliders with live preview of how scores change), disruption budget, default strategy.

## Core flows

### F1 · Record a disruption
Purchasing or manager: rail button "Record disruption" or say it in chat ("Central Cable Supply is shut for 7 days"). Form: type, entity, window, magnitude, note. On save:
1. Insert `disruptions` row; apply its data effect (cancel deliveries, delay ETA…).
2. Recompute projection.
3. Start an **analysis run** of the agent (trigger `disruption.recorded`) in a new conversation titled after the disruption. It streams into the workspace when open.
4. Brief panel opens on Overview with the first promise at risk.

Acceptance: first promise at risk is visible in under 10 s; resetting the disruption restores the projection.

### F2 · Ask and compare
Manager asks in chat. The agent calls read tools and `compare_plans`, replies with a short answer, renders a chart or table if useful (`display_chart`), and proposes plans with `propose_plan` (cards). It names the trade-off.

Acceptance: every number in the reply matches a tool result in the run trace.

### F3 · Live change
Manager edits a deadline (Orders tab), an arrival (Options tab) or the budget (Settings or KPI tile). Projection and plans update immediately (no model call). Open draft cards that are no longer valid are marked **Stale: data changed** with a "Refresh" button that asks the agent to re-propose (trigger `data.changed`).

Acceptance: an edit shows new statuses in under 1 s; stale cards cannot be approved.

### F4 · Edit, approve, reject
A card shows actions (e.g. "Send 6 units Indore warehouse → Rau shop by 26 Mar 10:00, ₹120"), orders saved and lost, cost, and an assignee for each action. Manager may:
- **Edit:** change units, destination, linked customer order, assignee, note, due time. The server re-validates against the engine (stock, capacity, budget, arrival) and shows the new impact before approval.
- **Approve:** creates tasks and notifications, writes the audit log, marks the card approved.
- **Reject:** reason required; the reason is added to the conversation and the agent proposes again with that constraint.

Acceptance: an invalid edit (more units than stock) shows the error inline and Approve stays disabled.

### F5 · Execute
Assignee gets an inbox item and an email copy. They acknowledge, start, finish, or block. Manager sees statuses on the card, the Tasks board and the brief's Activity tab.

### F6 · Customer communication
For every order a decision leaves late or unfilled, the card's "Customer calls" list shows customer name, contact, order id, original due, new expected time or "not filled", and a suggested message drafted by the agent. The manager can assign the call to shop staff as a task.

## Non-functional

- Every list: loading, empty, error states. Desktop and phone widths.
- Times are local Indore time (`Asia/Kolkata`), stored as `YYYY-MM-DDTHH:MM` strings in the operational tables (as in the starter), timestamps with time zone for audit/system rows.
- Money in INR, whole rupees.
- Accessibility: buttons are buttons, inputs have labels, colour is never the only signal (status badges carry text).

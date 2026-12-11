# 01 · Problem statement

## PS-03 verbatim

> **PS-03: Disruption Planner** (Machine Learning)
>
> Develop an AI-powered supply chain management system that helps businesses respond to unexpected disruptions, such as a critical supplier shutting down for 7 days. A single AI agent analyzes demand, inventory, and supplier availability to identify potential shortages and recommend suitable actions, such as alternate sourcing or inventory reallocation. A simple dashboard displays identified risks, suggested actions, and estimated delivery impacts, allowing a human planner to approve or reject recommendations. The initial prototype will focus on a small, predefined supply chain dataset and one disruption scenario, with advanced optimization, logistics planning, and real-time supplier integration planned for future implementations.

The repo's [PS.md](../PS.md) adds what the demo must show:

1. Start with a supplier disruption. Show the **first promise affected**.
2. Walk through the decision a manager would make.
3. **Change a deadline, arrival time, or budget live** and show the product respond.
4. Finish with **an action a real staff member could carry out**.
5. Be ready to **explain a trade-off** when two sensible ways to prioritise orders lead to different decisions.

### What each phrase obliges us to build

| PS phrase | Requirement |
|---|---|
| "A single AI agent" | One agent (one system prompt, one tool set), not a crew of agents. Helpers like a summariser are fine; they are not separate decision makers |
| "analyzes demand, inventory, and supplier availability" | Tools for orders and forecast demand, stock per location, suppliers with what they supply, lead time, capacity and status |
| "identify potential shortages" | Time-phased projection: which order, at which location, short by how many, from when |
| "recommend suitable actions, such as alternate sourcing or inventory reallocation" | Option generator covering at least: warehouse transfer, backup supplier, reallocation between customers or locations |
| "simple dashboard displays identified risks, suggested actions, and estimated delivery impacts" | The brief panel: risk table, action cards, impact per order (on time / late by N hours / not filled) |
| "allowing a human planner to approve or reject" | Cards with Approve, Edit, Reject (with reason). Nothing executes before approval |
| "small, predefined dataset and one disruption scenario" | Seeded data. The main scenario is a supplier pause; other disruptions are demo knobs |
| "advanced optimization, logistics planning, and real-time supplier integration planned for future" | Out of scope: a solver, route planning, live supplier APIs. Exhaustive search over a small option set is enough |

## The business problem

A distributor or retailer holds stock in warehouses and shops, buys from several suppliers, and has promised orders to customers with dates. When supply breaks, the manager must answer fast, before the next deadline:

1. **What breaks, and when?** Which promises fail, the first one first.
2. **What can we still do?** With the stock we have, where it sits, the suppliers who can still deliver, the trucks we have, the time left and the money we may spend.
3. **Who matters most?** Not every order is equal: a long-standing key account, a large high-margin order, an order with a late penalty, an order the manager has promised personally.
4. **What do we tell people?** Warehouse supervisors (what to send where), drivers (where to take the truck), shop staff (what is arriving), and customers whose orders will slip (new time or partial delivery).

Today this is done on paper and phone calls ([DEVLOG.md](../DEVLOG.md): "I stopped when I got to picking which warehouse to ask", "I still have to ring the shops with a decision").

## Users

| Role | Goal in a disruption |
|---|---|
| **Operations manager** (admin) | Understand the impact, compare plans, decide, assign, follow up |
| **Purchasing** | Record supplier events, book backup suppliers |
| **Warehouse supervisor** | Receive dispatch tasks for their warehouse, confirm, report problems |
| **Driver** | Receive pickup/delivery or reroute instructions |
| **Shop / branch staff** | See incoming stock and which customer orders it covers; call customers |

## Disruption catalogue

The prototype ships **one main scenario** (supplier pause, 7 days). The engine and agent must handle the others as live "what-if" changes because PS.md demands live changes. Each type maps to a change in data that the projection already understands.

| # | Disruption | Real-world example | Data change | In prototype |
|---|---|---|---|---|
| D1 | Supplier shutdown for N days | Factory closed, supplier insolvent | Cancel that supplier's scheduled dispatches inside the window | **Main scenario** |
| D2 | Supplier partial capacity | Supplier can ship 50 % | Scale quantities of its scheduled deliveries | Yes (knob) |
| D3 | Inbound shipment delayed | Truck breakdown, strike, weather | Move a delivery's ETA later | **Yes (knob: "backup van late again")** |
| D4 | Quality reject / batch recall | Lot fails inspection | Reduce on-hand stock at a location | Yes (knob) |
| D5 | Warehouse or shop outage | Power cut, flooding, audit lock | Location stock unavailable for a window | Schema yes, UI later |
| D6 | Demand spike | Festival rush, a large new order | Add orders or raise forecast | Yes (add order) |
| D7 | Customer change | Deadline pulled in, quantity raised | Edit order due / units | **Yes (edit deadline)** |
| D8 | Budget cut | Finance freezes spend | Lower the disruption budget | **Yes (edit budget)** |
| D9 | Route quote changes | Backup supplier raises price or ETA | Edit option cost / ETA / capacity | **Yes (edit arrival)** |
| D10 | Staff unavailable | Supervisor on leave | Employee `onShift=false`; tasks reassign | Yes (assignment picks on-shift staff) |
| D11 | Inventory record mismatch | Cycle count finds less than system | Adjust stock with a reason | Same as D4 |
| D12 | Customs / port hold | Import stuck | Same as D3 for long delays | Same as D3 |

A disruption has: type, affected entity (supplier, delivery, location, product, route), window (start, end), magnitude (percent, hours, units), status (active, resolved), source (manual, chat, import), and who recorded it.

## Decision rules the product must expose

Two sensible rules must be able to disagree (PS.md). The engine supports these strategies, each a ranking key over feasible plans:

| Strategy | Rule | Typical winner |
|---|---|---|
| Most orders on time | Maximise count of orders filled, then lowest cost | Many small orders |
| Customer priority | Maximise the sum of priority scores of orders filled, then lowest cost | Key accounts, high margin, penalties |
| Earliest deadline first | Protect the next deadline, then the next | The customer already at the counter |
| Most units | Maximise units delivered, then lowest cost | Big orders |
| Lowest cost | Cheapest plan that keeps every locked order | Tight budgets |

Hard constraints in every strategy: stock that exists, route capacity, arrival before due time, budget, and every order the manager **locked** ("must not slip") is saved or the plan is flagged infeasible.

**Customer priority score** (transparent, editable weights, shown in the UI):

```
score = w_tier·tier + w_tenure·min(years,10)/10 + w_margin·margin% + w_value·orderValue/maxValue + w_penalty·(penalty>0) + w_locked·locked
defaults: tier strategic=1, key=0.6, standard=0.2; w_tier=3, w_tenure=1, w_margin=2, w_value=1, w_penalty=1.5, w_locked=100
```

The verified trade-off in the starter data (tested in `packages/shared/src/planner.test.ts`): with the budget cut to ₹500, "most orders" saves PU-216 + PU-219 for ₹320 while "earliest deadline" saves PU-216 + PU-218 for ₹400.

## Scope

**In:** one company, a small seeded dataset, the disruption catalogue above as data changes, deterministic projection and plan search, one agent with tools, chat, interactive brief panel with charts, action cards with approve/edit/reject, task assignment to employees, in-app inbox, demo email, Outbox, audit log, demo sign-in as any employee, CSV import of CRM/inventory data, Vercel deploy.

**Out (say "future" in the demo):** real authentication, multi-tenant, live supplier/ERP/CRM APIs, WhatsApp/SMS, map-based route optimisation, an LP/MIP solver, ML demand forecasting beyond a simple moving average, mobile app.

## Success criteria (what judges should see)

1. Within 10 seconds of recording the supplier pause, the brief shows the first order at risk with its time and shortfall.
2. The agent, asked "what should we do?", calls tools (visible as steps), proposes at least two plans that differ, and explains the trade-off in two or three sentences with correct numbers.
3. Changing a deadline, an arrival or the budget re-runs the projection instantly and the agent's next answer reflects it.
4. The manager edits a card (for example, moves units to Rahul Industries), approves it, and a supervisor signed in on another tab sees the task in their inbox, acknowledges it, and the manager sees the status change.
5. A customer call list for orders that still slip, with names, order ids and suggested wording.

/**
 * Analysis tools (docs/06-tools.md): compute on the data or on a copy, never write operational rows.
 * `compare_plans` and `simulate_change` call the planner in @sto/shared.
 */
import "server-only";
import { toolArtifacts } from "@sto/db";
import {
  STRATEGIES, STRATEGY_IDS, applyChanges, comparePlans, computeKpis, customerScores, project, timeLabel,
  type DataChange, type OpsData, type Plan, type PlanComparison, type PriorityWeights,
} from "@sto/shared";
import { defineTool, toolError, type PlannerTool } from "../tools";

function compactPlan(data: OpsData, plan: Plan) {
  const customers = new Map(data.customers.map(c => [c.id, c.name]));
  const orders = new Map(data.orders.map(o => [o.id, o]));
  const who = (id: string) => customers.get(orders.get(id)?.customerId ?? "") ?? null;
  return {
    strategy: plan.strategy,
    label: plan.label,
    rule: plan.rule,
    saved: plan.saved.map(id => ({ orderId: id, customer: who(id) })),
    lost: plan.lost.map(id => ({ orderId: id, customer: who(id) })),
    lockedLost: plan.lockedLost,
    feasible: plan.feasible,
    cost: plan.cost,
    unitsMoved: plan.unitsMoved,
    actions: plan.actions.map(a => ({
      type: a.type, optionId: a.optionId ?? null, ...(a.shipmentId ? { shipmentId: a.shipmentId } : {}),
      ...(a.type === "reallocate" ? { productId: a.productId, fromLocationId: a.fromLocationId ?? null } : {}),
      units: a.units, from: a.fromLocationId ?? a.supplierId ?? null, toLocationId: a.toLocationId,
      forOrderIds: a.forOrderIds, eta: a.eta, etaLabel: timeLabel(a.eta), cost: a.cost,
    })),
    impact: plan.impact.map(i => ({ orderId: i.orderId, before: i.before, after: i.after, lateByHours: i.lateByHours, short: i.short })),
    reasons: plan.reasons,
  };
}

function compactComparison(data: OpsData, c: PlanComparison) {
  return {
    plans: c.plans.map(p => compactPlan(data, p)),
    sameAs: c.sameAs.map(g => g.map(s => STRATEGIES[s].label)),
    tradeoff: c.tradeoff ? { a: STRATEGIES[c.tradeoff.a].label, b: STRATEGIES[c.tradeoff.b].label, onlyA: c.tradeoff.onlyA, onlyB: c.tradeoff.onlyB, costDifference: c.tradeoff.costDifference, text: c.tradeoff.text } : null,
  };
}

export const comparePlansTool = defineTool("compare_plans", {
  description:
    "Build and compare plans under each strategy (customer-priority, most-orders, earliest-deadline, most-units, lowest-cost) on current data: orders saved and lost, cost, actions, per-order impact, which strategies agree (sameAs) and a one-sentence trade-off between the two that disagree most. Optional: a different budget, extra locked orders, options to exclude or force. Read-only. Also stores a chart source (chartSourceId) for a cost/saved bar chart.",
  step: "Comparing plans",
  timeoutMs: 15_000,
  async run(input, t) {
    const data = await t.data();
    const known = new Set(data.options.map(o => o.id));
    for (const id of [...(input.excludeOptionIds ?? []), ...(input.mustUseOptionIds ?? [])]) {
      if (!known.has(id)) throw toolError(`No option ${id}. Use list_options to find ids.`);
    }
    for (const id of input.lockedOrderIds ?? []) if (!data.orders.some(o => o.id === id)) throw toolError(`No order ${id}. Use list_orders to find ids.`);
    const working: OpsData = input.budget === undefined ? data : { ...data, settings: { ...data.settings, disruptionBudget: input.budget } };
    const comparison = comparePlans(working, input.strategies ?? STRATEGY_IDS, {
      lockedOrderIds: input.lockedOrderIds,
      excludeOptionIds: input.excludeOptionIds,
      mustUseOptionIds: input.mustUseOptionIds,
    });
    const rows = comparison.plans.map(p => ({ strategy: p.label, cost: p.cost, saved: p.saved.length, lost: p.lost.length }));
    const [stored] = await t.db
      .insert(toolArtifacts)
      .values({ kind: "plan_comparison", conversationId: t.conversationId, data: { rows, xKey: "strategy", dataVersion: data.settings.dataVersion } })
      .returning({ id: toolArtifacts.id });
    return {
      ...compactComparison(working, comparison),
      budget: working.settings.disruptionBudget,
      defaultStrategy: data.settings.defaultStrategy,
      chartSourceId: stored!.id,
      dataVersion: data.settings.dataVersion,
    };
  },
});

export const simulateChangeTool = defineTool("simulate_change", {
  description:
    "What-if on a copy of the data, never saved: apply changes (order due time or units, option ETA/capacity/cost, budget, a shipment or option delay in hours, supplier capacity %, stock adjustment for 'locationId:productId') and get before/after KPIs, which orders change status, and the plan for one strategy before and after. Values: times as YYYY-MM-DDTHH:MM; delays and option_eta as hours (number) or a time.",
  step: "Trying a what-if",
  timeoutMs: 15_000,
  async run(input, t) {
    const data = await t.data();
    let after: OpsData;
    try {
      after = applyChanges(data, input.changes as DataChange[]);
    } catch (err) {
      throw toolError(`${err instanceof Error ? err.message : "Bad change."} Use list_orders, list_options or get_inventory to find ids.`);
    }
    const strategy = input.strategy ?? data.settings.defaultStrategy;
    const beforeProjection = project(data);
    const afterProjection = project(after);
    const kpis = (d: OpsData, p: typeof beforeProjection) => {
      const k = computeKpis(d, p);
      return { ordersAtRisk: k.ordersAtRisk, unitsShort: k.unitsShort, valueAtRisk: k.valueAtRisk, firstBreach: k.firstBreach ? { orderId: k.firstBreach.orderId, due: k.firstBreach.due, dueLabel: timeLabel(k.firstBreach.due), short: k.firstBreach.short } : null, budgetLeft: k.budgetLeft };
    };
    const prior = new Map(beforeProjection.map(p => [p.orderId, p]));
    const changed = afterProjection
      .filter(p => !p.forecast)
      .filter(p => {
        const b = prior.get(p.orderId);
        return !b || b.state !== p.state || b.short !== p.short || b.lateByHours !== p.lateByHours;
      })
      .map(p => {
        const b = prior.get(p.orderId);
        return { orderId: p.orderId, before: b?.state ?? null, after: p.state, shortBefore: b?.short ?? 0, shortAfter: p.short, lateByHoursAfter: p.lateByHours };
      });
    const planBefore = comparePlans(data, [strategy]).plans[0]!;
    const planAfter = comparePlans(after, [strategy]).plans[0]!;
    return {
      simulated: true,
      saved: false,
      changes: input.changes,
      before: kpis(data, beforeProjection),
      after: kpis(after, afterProjection),
      ordersChanged: changed.slice(0, 20),
      plan: {
        strategy: STRATEGIES[strategy].label,
        before: { saved: planBefore.saved, lost: planBefore.lost, cost: planBefore.cost },
        after: { saved: planAfter.saved, lost: planAfter.lost, cost: planAfter.cost },
      },
      dataVersion: data.settings.dataVersion,
    };
  },
});

export const scoreCustomersTool = defineTool("score_customers", {
  description:
    "Rank customers by priority score with the breakdown (tier, tenure, margin, order value, late penalty, locked) under the current weights or under the weights you pass (missing weights keep their current value). Shows rank changes when weights are given.",
  step: "Ranking customers",
  async run(input, t) {
    const data = await t.data();
    const current = data.settings.priorityWeights;
    const weights: PriorityWeights = { ...current, ...(input.weights ?? {}) };
    const now = customerScores(data, current);
    const next = customerScores(data, weights);
    const name = new Map(data.customers.map(c => [c.id, c]));
    const rank = (scores: Map<string, { total: number }>) => [...scores].sort((a, b) => b[1].total - a[1].total).map(([id]) => id);
    const currentRank = rank(now);
    const items = rank(next).map((id, i) => ({
      rank: i + 1,
      previousRank: input.weights ? currentRank.indexOf(id) + 1 : undefined,
      customerId: id,
      customer: name.get(id)?.name ?? id,
      tier: name.get(id)?.tier ?? null,
      score: next.get(id)!,
    }));
    return { weights, items: items.slice(0, 20), total: items.length, dataVersion: data.settings.dataVersion };
  },
});

export const ANALYSIS_TOOLS: PlannerTool[] = [comparePlansTool, simulateChangeTool, scoreCustomersTool] as PlannerTool[];

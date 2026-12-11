import type { Customer, CustomerTier, OpsData, Order, PriorityWeights } from "./types.ts";

export const DEFAULT_WEIGHTS: PriorityWeights = { tier: 3, tenure: 1, margin: 2, value: 1, penalty: 1.5, locked: 100 };

export const TIER_VALUE: Record<CustomerTier, number> = { strategic: 1, key: 0.6, standard: 0.2 };

export interface ScoreBreakdown {
  tier: number;
  tenure: number;
  margin: number;
  value: number;
  penalty: number;
  locked: number;
  total: number;
}

/** Whole years between two dates (`YYYY-MM-DD…`), never negative. */
export function yearsBetween(since: string, asOf: string): number {
  const a = Date.parse(since.slice(0, 10) + "T00:00Z");
  const b = Date.parse(asOf.slice(0, 10) + "T00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return 0;
  return (b - a) / (365.25 * 86_400_000);
}

export function orderValue(order: Pick<Order, "units" | "unitPrice">): number {
  return order.units * order.unitPrice;
}

/**
 * score = w_tier·tier + w_tenure·min(years,10)/10 + w_margin·margin% + w_value·orderValue/maxValue
 *       + w_penalty·(penalty>0) + w_locked·locked
 */
export function scoreOrder(
  order: Order,
  customer: Customer | undefined,
  weights: PriorityWeights,
  maxValue: number,
  asOf: string,
): ScoreBreakdown {
  const round = (n: number) => Math.round(n * 100) / 100;
  const tier = weights.tier * (customer ? TIER_VALUE[customer.tier] : 0);
  const tenure = weights.tenure * (customer ? Math.min(yearsBetween(customer.customerSince, asOf), 10) / 10 : 0);
  const margin = weights.margin * (customer ? customer.marginPct / 100 : 0);
  const value = weights.value * (maxValue > 0 ? orderValue(order) / maxValue : 0);
  const penalty = weights.penalty * (order.latePenaltyPerDay > 0 ? 1 : 0);
  const locked = weights.locked * (order.locked ? 1 : 0);
  return {
    tier: round(tier),
    tenure: round(tenure),
    margin: round(margin),
    value: round(value),
    penalty: round(penalty),
    locked: round(locked),
    total: round(tier + tenure + margin + value + penalty + locked),
  };
}

/** Priority score per open order, keyed by order id. */
export function orderScores(data: OpsData, weights: PriorityWeights = data.settings.priorityWeights): Map<string, ScoreBreakdown> {
  const open = data.orders.filter(o => o.status === "open");
  const maxValue = Math.max(0, ...open.map(orderValue));
  const customers = new Map(data.customers.map(c => [c.id, c]));
  return new Map(open.map(o => [o.id, scoreOrder(o, customers.get(o.customerId), weights, maxValue, data.settings.horizonStart)]));
}

/** A customer's score is the score of their best open order (or the customer alone when none). */
export function customerScores(data: OpsData, weights: PriorityWeights = data.settings.priorityWeights): Map<string, ScoreBreakdown> {
  const byOrder = orderScores(data, weights);
  const result = new Map<string, ScoreBreakdown>();
  for (const order of data.orders) {
    const score = byOrder.get(order.id);
    if (!score) continue;
    const current = result.get(order.customerId);
    if (!current || score.total > current.total) result.set(order.customerId, score);
  }
  for (const customer of data.customers) {
    if (result.has(customer.id)) continue;
    const ghost: Order = {
      id: "", customerId: customer.id, productId: "", locationId: "", units: 0, due: "", unitPrice: 0,
      latePenaltyPerDay: 0, locked: false, status: "open",
    };
    result.set(customer.id, scoreOrder(ghost, customer, weights, 1, data.settings.horizonStart));
  }
  return result;
}

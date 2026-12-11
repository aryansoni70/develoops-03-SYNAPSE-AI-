import { actionArrivals, budgetLeft, project, stockKey, startingStock, shipmentArrivals, demandRows } from "./projection.ts";
import { orderScores } from "./scoring.ts";
import { rupees } from "./time.ts";
import type { ActionType, OpsData, OptionKind, OrderProjection, OrderState, PlanAction, Strategy, SupplyOption } from "./types.ts";
import { STRATEGY_IDS } from "./types.ts";

export const STRATEGIES: Record<Strategy, { label: string; rule: string }> = {
  "customer-priority": {
    label: "Customer priority",
    rule: "Keep the orders with the highest priority score (tier, tenure, margin, value, penalty), then spend the least.",
  },
  "most-orders": {
    label: "Most orders on time",
    rule: "Keep the largest number of orders, then spend the least.",
  },
  "earliest-deadline": {
    label: "Earliest deadline first",
    rule: "Protect the next deadline first, then the one after.",
  },
  "most-units": {
    label: "Most units delivered",
    rule: "Fill the most units across all orders, then spend the least.",
  },
  "lowest-cost": {
    label: "Lowest cost",
    rule: "Spend the least per order kept, while keeping every locked order.",
  },
};

export const OPTION_ACTION: Record<OptionKind, ActionType> = {
  warehouse_transfer: "transfer",
  backup_supplier: "buy",
  expedite: "expedite",
  reroute: "reroute",
};

/** Above this many at-risk orders only the earliest ones are searched exhaustively. */
export const MAX_SEARCH = 14;
/** Try several option orderings per subset while the search stays this small. */
const MAX_ALLOCATIONS = 20_000;

export interface PlanParams {
  budget?: number;
  lockedOrderIds?: string[];
  excludeOptionIds?: string[];
  mustUseOptionIds?: string[];
}

export interface OrderImpact {
  orderId: string;
  customerId: string;
  locationId: string;
  due: string;
  units: number;
  before: OrderState;
  after: OrderState;
  lateByHours: number | null;
  short: number;
}

export interface Plan {
  strategy: Strategy;
  label: string;
  rule: string;
  actions: PlanAction[];
  cost: number;
  saved: string[];
  lost: string[];
  lockedLost: string[];
  unitsMoved: number;
  impact: OrderImpact[];
  reasons: string[];
  feasible: boolean;
}

interface Candidate {
  actions: PlanAction[];
  cost: number;
  saved: OrderProjection[];
  after: OrderProjection[];
}

/** Options usable right now: supplier active, still valid, not excluded, with capacity left. */
export function usableOptions(data: OpsData, params: PlanParams = {}): SupplyOption[] {
  const suppliers = new Map(data.suppliers.map(s => [s.id, s]));
  const excluded = new Set(params.excludeOptionIds ?? []);
  const start = `${data.settings.horizonStart}T00:00`;
  return data.options.filter(o => {
    if (excluded.has(o.id)) return false;
    if (o.supplierId && suppliers.get(o.supplierId)?.status !== "active") return false;
    if (o.validUntil && o.validUntil < start) return false;
    if (o.kind === "reroute") {
      const shipment = data.shipments.find(s => s.id === o.shipmentId);
      if (!shipment || shipment.status === "cancelled" || shipment.status === "received") return false;
    }
    return optionCapacityLeft(data, o) > 0;
  });
}

/** Units an option can still carry after approved actions already booked on it. */
export function optionCapacityLeft(data: OpsData, option: SupplyOption, plannedOnOption = 0): number {
  const booked = data.shipments.filter(s => s.optionId === option.id && s.status !== "cancelled").reduce((t, s) => t + s.units, 0);
  let capacity = option.capacity;
  if (option.kind === "reroute") {
    const shipment = data.shipments.find(s => s.id === option.shipmentId);
    capacity = Math.min(capacity, shipment?.units ?? 0);
  }
  return Math.max(0, capacity - booked - plannedOnOption);
}

function makeAction(option: SupplyOption, toLocationId: string, units: number, orderId: string): PlanAction {
  return {
    id: "",
    type: OPTION_ACTION[option.kind],
    optionId: option.id,
    shipmentId: option.shipmentId,
    productId: option.productId,
    units,
    fromLocationId: option.sourceLocationId,
    supplierId: option.supplierId,
    toLocationId,
    forOrderIds: [orderId],
    eta: option.eta,
    cost: units * option.costPerUnit,
  };
}

/** Merge actions on the same option and destination; number them A1, A2… */
export function mergeActions(actions: PlanAction[]): PlanAction[] {
  const merged = new Map<string, PlanAction>();
  for (const action of actions) {
    const key = `${action.type}|${action.optionId ?? action.shipmentId ?? ""}|${action.toLocationId}`;
    const existing = merged.get(key);
    if (existing) {
      existing.units += action.units;
      existing.cost += action.cost;
      for (const id of action.forOrderIds) if (!existing.forOrderIds.includes(id)) existing.forOrderIds.push(id);
    } else merged.set(key, { ...action, forOrderIds: [...action.forOrderIds] });
  }
  return [...merged.values()].map((a, i) => ({ ...a, id: `A${i + 1}` }));
}

/** Greedy fill of the target orders, taking options in the given order, respecting stock, capacity, budget and ETA. */
function allocate(data: OpsData, target: Set<string>, options: SupplyOption[], budget: number): PlanAction[] | null {
  const stock = startingStock(data);
  const arrivals = shipmentArrivals(data).sort((a, b) => a.eta.localeCompare(b.eta));
  const usedOnOption = new Map<string, number>();
  const usedFromSource = new Map<string, number>();
  let spent = 0;
  const added: PlanAction[] = [];
  let next = 0;

  for (const row of demandRows(data)) {
    while (next < arrivals.length && arrivals[next]!.eta <= row.due) {
      const a = arrivals[next++]!;
      const key = stockKey(a.locationId, a.productId);
      stock.set(key, (stock.get(key) ?? 0) + a.units);
    }
    const key = stockKey(row.locationId, row.productId);
    let available = stock.get(key) ?? 0;
    if (available >= row.units) {
      stock.set(key, available - row.units);
      continue;
    }
    if (!target.has(row.orderId)) continue;
    let short = row.units - available;
    for (const option of options) {
      if (short === 0) break;
      if (option.productId !== row.productId || option.eta > row.due || !option.destinations.includes(row.locationId)) continue;
      if (option.sourceLocationId === row.locationId) continue;
      let limit = optionCapacityLeft(data, option, usedOnOption.get(option.id) ?? 0);
      if (option.kind === "warehouse_transfer" && option.sourceLocationId) {
        const sourceKey = stockKey(option.sourceLocationId, option.productId);
        limit = Math.min(limit, (startingStock(data).get(sourceKey) ?? 0) - (usedFromSource.get(sourceKey) ?? 0));
      }
      if (option.costPerUnit > 0) limit = Math.min(limit, Math.floor((budget - spent) / option.costPerUnit));
      const units = Math.max(0, Math.min(short, limit));
      if (units <= 0) continue;
      added.push(makeAction(option, row.locationId, units, row.orderId));
      usedOnOption.set(option.id, (usedOnOption.get(option.id) ?? 0) + units);
      if (option.kind === "warehouse_transfer" && option.sourceLocationId) {
        const sourceKey = stockKey(option.sourceLocationId, option.productId);
        usedFromSource.set(sourceKey, (usedFromSource.get(sourceKey) ?? 0) + units);
      }
      spent += units * option.costPerUnit;
      short -= units;
      available += units;
    }
    if (short > 0) return null;
    stock.set(key, available - row.units);
  }
  return mergeActions(added);
}

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  const out: T[][] = [];
  items.forEach((item, i) => {
    for (const rest of permutations([...items.slice(0, i), ...items.slice(i + 1)])) out.push([item, ...rest]);
  });
  return out;
}

function withLocks(data: OpsData, lockedOrderIds: string[] | undefined): OpsData {
  if (!lockedOrderIds?.length) return data;
  const locked = new Set(lockedOrderIds);
  return { ...data, orders: data.orders.map(o => (locked.has(o.id) ? { ...o, locked: true } : o)) };
}

/** Every distinct feasible outcome (by set of saved orders), at its lowest cost. */
function candidates(data: OpsData, params: PlanParams): { atRisk: OrderProjection[]; pool: Candidate[]; before: OrderProjection[] } {
  const before = project(data);
  const atRisk = before.filter(p => p.atRisk && !p.forecast);
  const searched = atRisk.slice(0, MAX_SEARCH);
  const budget = params.budget ?? budgetLeft(data);
  const byCost = usableOptions(data, params).sort((a, b) => a.costPerUnit - b.costPerUnit || a.eta.localeCompare(b.eta) || a.id.localeCompare(b.id));
  const subsets = 1 << searched.length;
  const orderings = byCost.length <= 5 && subsets * permutations(byCost).length <= MAX_ALLOCATIONS ? permutations(byCost) : [byCost];
  const must = params.mustUseOptionIds ?? [];
  const seen = new Map<string, Candidate>();

  for (let mask = 0; mask < subsets; mask++) {
    const target = new Set(searched.filter((_, i) => mask & (1 << i)).map(o => o.orderId));
    let best: { actions: PlanAction[]; cost: number } | null = null;
    for (const ordering of orderings) {
      const actions = allocate(data, target, ordering, budget);
      if (!actions) continue;
      const cost = actions.reduce((t, a) => t + a.cost, 0);
      if (!best || cost < best.cost) best = { actions, cost };
    }
    if (!best) continue;
    if (must.length && !must.every(id => best!.actions.some(a => a.optionId === id))) continue;
    const after = project(data, actionArrivals(data, best.actions));
    const saved = atRisk.filter(o => after.find(p => p.orderId === o.orderId)?.atRisk === false);
    const key = saved.map(o => o.orderId).join(",");
    const current = seen.get(key);
    if (!current || best.cost < current.cost) seen.set(key, { actions: best.actions, cost: best.cost, saved, after });
  }
  return { atRisk, pool: [...seen.values()], before };
}

type Key = number[];

function scoreKey(strategy: Strategy, c: Candidate, atRisk: OrderProjection[], scores: Map<string, number>): Key {
  const savedIds = new Set(c.saved.map(o => o.orderId));
  const lockedMissed = atRisk.filter(o => o.locked && !savedIds.has(o.orderId)).length;
  const units = c.saved.reduce((t, o) => t + o.units, 0);
  const priority = Math.round(c.saved.reduce((t, o) => t + (scores.get(o.orderId) ?? 0), 0) * 100);
  switch (strategy) {
    case "most-orders":
      return [lockedMissed, -c.saved.length, c.cost, -units];
    case "customer-priority":
      return [lockedMissed, -priority, c.cost, -c.saved.length];
    case "most-units":
      return [lockedMissed, -units, c.cost, -c.saved.length];
    case "earliest-deadline":
      return [lockedMissed, ...atRisk.map(o => (savedIds.has(o.orderId) ? 0 : 1)), c.cost];
    case "lowest-cost":
      return [lockedMissed, c.saved.length ? c.cost / c.saved.length : Number.MAX_SAFE_INTEGER, -c.saved.length];
  }
}

function compareKeys(a: Key, b: Key): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

function toPlan(data: OpsData, strategy: Strategy, best: Candidate, atRisk: OrderProjection[], before: OrderProjection[]): Plan {
  const savedIds = new Set(best.saved.map(o => o.orderId));
  const lost = atRisk.filter(o => !savedIds.has(o.orderId));
  const impact: OrderImpact[] = before.filter(p => !p.forecast).map(p => {
    const after = best.after.find(a => a.orderId === p.orderId)!;
    return {
      orderId: p.orderId, customerId: p.customerId, locationId: p.locationId, due: p.due, units: p.units,
      before: p.state, after: after.state, lateByHours: after.lateByHours, short: after.short,
    };
  });
  const customers = new Map(data.customers.map(c => [c.id, c.name]));
  const reasons = !atRisk.length
    ? ["Every order is covered. Nothing to send."]
    : [
        STRATEGIES[strategy].rule,
        `Saves ${best.saved.length} of ${atRisk.length} orders at risk for ${rupees(best.cost)}.`,
        ...lost.map(o => {
          const after = best.after.find(a => a.orderId === o.orderId)!;
          const when = after.lateByHours !== null ? `late by ${after.lateByHours} h` : "not filled in the horizon";
          return `${o.orderId} (${customers.get(o.customerId) ?? o.customerId})${o.locked ? " (must not slip)" : ""} stays short by ${after.short}, ${when}.`;
        }),
      ];
  return {
    strategy,
    label: STRATEGIES[strategy].label,
    rule: STRATEGIES[strategy].rule,
    actions: best.actions,
    cost: best.cost,
    saved: best.saved.map(o => o.orderId),
    lost: lost.map(o => o.orderId),
    lockedLost: lost.filter(o => o.locked).map(o => o.orderId),
    unitsMoved: best.actions.reduce((t, a) => t + a.units, 0),
    impact,
    reasons,
    feasible: !lost.some(o => o.locked),
  };
}

const EMPTY: Candidate = { actions: [], cost: 0, saved: [], after: [] };

export function buildPlans(rawData: OpsData, strategies: readonly Strategy[] = STRATEGY_IDS, params: PlanParams = {}): Plan[] {
  const data = withLocks(rawData, params.lockedOrderIds);
  const { atRisk, pool, before } = candidates(data, params);
  const scores = new Map([...orderScores(data)].map(([id, s]) => [id, s.total]));
  const fallback = { ...EMPTY, after: before };
  return strategies.map(strategy => {
    const ranked = [...pool].sort((a, b) => compareKeys(scoreKey(strategy, a, atRisk, scores), scoreKey(strategy, b, atRisk, scores)));
    return toPlan(data, strategy, ranked[0] ?? fallback, atRisk, before);
  });
}

export function buildPlan(data: OpsData, strategy: Strategy, params: PlanParams = {}): Plan {
  return buildPlans(data, [strategy], params)[0]!;
}

export interface PlanComparison {
  plans: Plan[];
  /** Strategies that produce the same saved set and cost, grouped. */
  sameAs: Strategy[][];
  tradeoff: { a: Strategy; b: Strategy; onlyA: string[]; onlyB: string[]; costDifference: number; text: string } | null;
  dataVersion: number;
}

/** Plans for each strategy, which agree, and the sharpest disagreement in one sentence. */
export function comparePlans(data: OpsData, strategies: readonly Strategy[] = STRATEGY_IDS, params: PlanParams = {}): PlanComparison {
  const plans = buildPlans(data, strategies, params);
  const signature = (p: Plan) => `${[...p.saved].sort().join(",")}|${p.cost}`;
  const groups = new Map<string, Strategy[]>();
  for (const p of plans) groups.set(signature(p), [...(groups.get(signature(p)) ?? []), p.strategy]);
  const sameAs = [...groups.values()].filter(g => g.length > 1);

  let tradeoff: PlanComparison["tradeoff"] = null;
  let bestDiff = 0;
  const customers = new Map(data.customers.map(c => [c.id, c.name]));
  const orders = new Map(data.orders.map(o => [o.id, o]));
  const name = (id: string) => `${id} ${customers.get(orders.get(id)?.customerId ?? "") ?? ""}`.trim();
  for (let i = 0; i < plans.length; i++) {
    for (let j = i + 1; j < plans.length; j++) {
      const a = plans[i]!;
      const b = plans[j]!;
      const onlyA = a.saved.filter(id => !b.saved.includes(id));
      const onlyB = b.saved.filter(id => !a.saved.includes(id));
      const diff = onlyA.length + onlyB.length;
      if (diff > bestDiff) {
        bestDiff = diff;
        const costDifference = a.cost - b.cost;
        const costText = costDifference === 0 ? "at the same cost" : `${rupees(Math.abs(costDifference))} ${costDifference > 0 ? "more" : "less"}`;
        tradeoff = {
          a: a.strategy, b: b.strategy, onlyA, onlyB, costDifference,
          text: `${a.label} saves ${onlyA.map(name).join(", ") || "no extra order"} and drops ${onlyB.map(name).join(", ") || "nothing extra"}, ${costText} than ${b.label} (${rupees(a.cost)} vs ${rupees(b.cost)}).`,
        };
      }
    }
  }
  return { plans, sameAs, tradeoff, dataVersion: data.settings.dataVersion };
}

export interface CallItem {
  orderId: string;
  customerId: string;
  customerName: string;
  locationId: string;
  due: string;
  units: number;
  short: number;
  lateByHours: number | null;
  newTime: string | null;
}

/** Customers whose order a plan cannot keep on time. */
export function callList(data: OpsData, plan: Pick<Plan, "impact" | "lost">): CallItem[] {
  const customers = new Map(data.customers.map(c => [c.id, c.name]));
  return plan.impact
    .filter(i => plan.lost.includes(i.orderId) || i.after !== "covered")
    .map(i => ({
      orderId: i.orderId,
      customerId: i.customerId,
      customerName: customers.get(i.customerId) ?? i.customerId,
      locationId: i.locationId,
      due: i.due,
      units: i.units,
      short: i.short,
      lateByHours: i.lateByHours,
      newTime: i.lateByHours !== null ? addLate(i.due, i.lateByHours) : null,
    }));
}

function addLate(due: string, hours: number): string {
  return new Date(Date.parse(due + ":00Z") + hours * 3_600_000).toISOString().slice(0, 16);
}

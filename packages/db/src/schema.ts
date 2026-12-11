import { boolean, doublePrecision, index, integer, jsonb, numeric, pgTable, primaryKey, serial, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { MessagePart, PlanAction, PriorityWeights, Strategy } from "@sto/shared";

// Operational times are local Indore strings (`YYYY-MM-DDTHH:MM`) so the engine compares them directly.
// System times are timestamptz. Money is whole rupees.

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const settings = pgTable("settings", {
  id: text("id").primaryKey(),
  companyName: text("company_name").notNull(),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  horizonStart: text("horizon_start").notNull(),
  horizonDays: integer("horizon_days").notNull(),
  disruptionBudget: integer("disruption_budget").notNull(),
  defaultStrategy: text("default_strategy").$type<Strategy>().notNull(),
  priorityWeights: jsonb("priority_weights").$type<PriorityWeights>().notNull(),
  /** Bumped on every operational write; a recommendation computed on an older version is stale. */
  dataVersion: integer("data_version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable("products", {
  id: text("id").primaryKey(),
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  unit: text("unit").notNull().default("pcs"),
  unitCost: integer("unit_cost").notNull(),
  unitPrice: integer("unit_price").notNull(),
  category: text("category"),
});

export const locations = pgTable("locations", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["warehouse", "shop", "customer_site"] }).notNull(),
  city: text("city"),
  address: text("address"),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  managerEmployeeId: text("manager_employee_id"),
});

export const inventory = pgTable("inventory", {
  locationId: text("location_id").notNull().references(() => locations.id, { onDelete: "cascade" }),
  productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  onHand: integer("on_hand").notNull(),
  reserved: integer("reserved").notNull().default(0),
  safetyStock: integer("safety_stock").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.locationId, t.productId] })]);

export const suppliers = pgTable("suppliers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  kind: text("kind", { enum: ["primary", "backup"] }).notNull(),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  city: text("city"),
  reliability: doublePrecision("reliability"),
  status: text("status", { enum: ["active", "paused", "blocked"] }).notNull().default("active"),
  notes: text("notes"),
});

export const supplierProducts = pgTable("supplier_products", {
  supplierId: text("supplier_id").notNull().references(() => suppliers.id, { onDelete: "cascade" }),
  productId: text("product_id").notNull().references(() => products.id, { onDelete: "cascade" }),
  unitCost: integer("unit_cost").notNull(),
  leadTimeHours: integer("lead_time_hours").notNull(),
  capacityPerDay: integer("capacity_per_day").notNull(),
  minOrderQty: integer("min_order_qty").notNull().default(1),
  destinations: jsonb("destinations").$type<string[]>().notNull(),
}, t => [primaryKey({ columns: [t.supplierId, t.productId] })]);

export const inboundShipments = pgTable("inbound_shipments", {
  id: text("id").primaryKey(),
  supplierId: text("supplier_id"),
  sourceLocationId: text("source_location_id"),
  productId: text("product_id").notNull(),
  destinationLocationId: text("destination_location_id").notNull(),
  units: integer("units").notNull(),
  dispatchAt: text("dispatch_at").notNull(),
  eta: text("eta").notNull(),
  status: text("status", { enum: ["scheduled", "in_transit", "received", "cancelled"] }).notNull(),
  vehicleId: text("vehicle_id"),
  origin: text("origin", { enum: ["plan", "manual", "approved_task"] }).notNull().default("plan"),
  recommendationId: uuid("recommendation_id"),
  /** The option an approved action was booked on (capacity accounting). */
  optionId: text("option_id"),
  /** What an approved action costs (budget accounting). */
  cost: integer("cost").notNull().default(0),
});

export const options = pgTable("options", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["warehouse_transfer", "backup_supplier", "expedite", "reroute"] }).notNull(),
  productId: text("product_id").notNull(),
  sourceLocationId: text("source_location_id"),
  supplierId: text("supplier_id"),
  /** For reroutes: the shipment that would be moved. */
  shipmentId: text("shipment_id"),
  destinations: jsonb("destinations").$type<string[]>().notNull(),
  capacity: integer("capacity").notNull(),
  eta: text("eta").notNull(),
  costPerUnit: integer("cost_per_unit").notNull(),
  vehicleId: text("vehicle_id"),
  validUntil: text("valid_until"),
  notes: text("notes"),
});

export const customers = pgTable("customers", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  tier: text("tier", { enum: ["strategic", "key", "standard"] }).notNull().default("standard"),
  customerSince: text("customer_since").notNull(),
  lifetimeRevenue: integer("lifetime_revenue").notNull().default(0),
  marginPct: integer("margin_pct").notNull().default(0),
  contactName: text("contact_name"),
  phone: text("phone"),
  email: text("email"),
  preferredChannel: text("preferred_channel", { enum: ["phone", "email"] }).notNull().default("phone"),
  notes: text("notes"),
});

export const orders = pgTable("orders", {
  id: text("id").primaryKey(),
  customerId: text("customer_id").notNull(),
  productId: text("product_id").notNull(),
  locationId: text("location_id").notNull(),
  units: integer("units").notNull(),
  due: text("due").notNull(),
  unitPrice: integer("unit_price").notNull(),
  latePenaltyPerDay: integer("late_penalty_per_day").notNull().default(0),
  kind: text("kind", { enum: ["pickup", "delivery"] }).notNull().default("pickup"),
  locked: boolean("locked").notNull().default(false),
  status: text("status", { enum: ["open", "fulfilled", "cancelled"] }).notNull().default("open"),
  notes: text("notes"),
});

export const forecastDemand = pgTable("forecast_demand", {
  locationId: text("location_id").notNull(),
  productId: text("product_id").notNull(),
  date: text("date").notNull(),
  units: integer("units").notNull(),
  method: text("method", { enum: ["manual", "moving_average_4w"] }).notNull().default("manual"),
}, t => [primaryKey({ columns: [t.locationId, t.productId, t.date] })]);

export const vehicles = pgTable("vehicles", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["van", "truck"] }).notNull(),
  capacityUnits: integer("capacity_units").notNull(),
  currentLocationId: text("current_location_id"),
  status: text("status", { enum: ["available", "in_transit", "maintenance"] }).notNull(),
  driverEmployeeId: text("driver_employee_id"),
});

export const employees = pgTable("employees", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  role: text("role", { enum: ["manager", "purchasing", "warehouse_supervisor", "driver", "shop_staff"] }).notNull(),
  locationId: text("location_id"),
  phone: text("phone"),
  email: text("email"),
  onShift: boolean("on_shift").notNull().default(true),
  skills: jsonb("skills").$type<string[]>().notNull().default([]),
});

export const disruptions = pgTable("disruptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  type: text("type").notNull(),
  title: text("title").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  startsAt: text("starts_at").notNull(),
  endsAt: text("ends_at").notNull(),
  magnitude: jsonb("magnitude").$type<Record<string, number | string>>().notNull().default({}),
  status: text("status", { enum: ["active", "resolved"] }).notNull().default("active"),
  source: text("source", { enum: ["manual", "chat", "import"] }).notNull().default("manual"),
  recordedBy: text("recorded_by"),
  conversationId: uuid("conversation_id"),
  note: text("note"),
  /** The agent's one-sentence brief summary (update_brief). */
  briefSummary: text("brief_summary"),
  createdAt: createdAt(),
});

export const disruptionEffects = pgTable("disruption_effects", {
  id: serial("id").primaryKey(),
  disruptionId: uuid("disruption_id").notNull().references(() => disruptions.id, { onDelete: "cascade" }),
  tableName: text("table_name").notNull(),
  rowId: text("row_id").notNull(),
  column: text("column").notNull(),
  before: jsonb("before"),
  after: jsonb("after"),
});

// --- agent and conversations (ported from Aceraa) ---------------------------------------------

export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title"),
  employeeId: text("employee_id").notNull(),
  disruptionId: uuid("disruption_id"),
  summary: text("summary"),
  summaryThrough: integer("summary_through").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["user", "assistant", "system"] }).notNull(),
  content: text("content").notNull().default(""),
  parts: jsonb("parts").$type<MessagePart[]>().notNull().default([]),
  status: text("status", { enum: ["complete", "streaming", "stopped", "error"] }).notNull().default("complete"),
  model: text("model"),
  tokensIn: integer("tokens_in").notNull().default(0),
  tokensOut: integer("tokens_out").notNull().default(0),
  createdAt: createdAt(),
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
}, t => [index("messages_conversation_idx").on(t.conversationId, t.createdAt)]);

export const agentRuns = pgTable("agent_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  agent: text("agent").notNull(),
  trigger: text("trigger").notNull().default("chat"),
  promptVersion: text("prompt_version"),
  model: text("model"),
  status: text("status").notNull(),
  durationMs: integer("duration_ms"),
  tokensIn: integer("tokens_in").notNull().default(0),
  tokensOut: integer("tokens_out").notNull().default(0),
  costUsd: numeric("cost_usd"),
  steps: jsonb("steps").$type<unknown[]>().notNull().default([]),
  output: jsonb("output").$type<Record<string, unknown>>(),
  conversationId: uuid("conversation_id"),
  messageId: uuid("message_id"),
  employeeId: text("employee_id"),
  createdAt: createdAt(),
});

export const agentRunEvents = pgTable("agent_run_events", {
  id: serial("id").primaryKey(),
  runId: uuid("run_id").notNull().references(() => agentRuns.id, { onDelete: "cascade" }),
  seq: integer("seq").notNull(),
  kind: text("kind").notNull(),
  status: text("status").notNull(),
  name: text("name"),
  stepIndex: integer("step_index"),
  atMs: integer("at_ms").notNull().default(0),
  durationMs: integer("duration_ms"),
  tokensIn: integer("tokens_in"),
  tokensOut: integer("tokens_out"),
  costUsd: numeric("cost_usd"),
  detail: jsonb("detail").$type<Record<string, unknown>>(),
});

/** Big tool outputs (timelines, tables) kept server-side; the model gets an id and a preview. */
export const toolArtifacts = pgTable("tool_artifacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").notNull(),
  conversationId: uuid("conversation_id"),
  data: jsonb("data").$type<unknown>().notNull(),
  createdAt: createdAt(),
});

// --- decisions and execution -------------------------------------------------------------------

export const recommendations = pgTable("recommendations", {
  id: uuid("id").primaryKey().defaultRandom(),
  disruptionId: uuid("disruption_id"),
  conversationId: uuid("conversation_id"),
  messageId: uuid("message_id"),
  strategy: text("strategy").notNull(),
  title: text("title").notNull(),
  status: text("status", { enum: ["draft", "approved", "rejected", "stale", "superseded"] }).notNull().default("draft"),
  currentRevision: integer("current_revision").notNull().default(1),
  createdBy: text("created_by").notNull(),
  decidedBy: text("decided_by"),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  rejectReason: text("reject_reason"),
  dataVersion: integer("data_version").notNull(),
  createdAt: createdAt(),
});

export interface CustomerCall {
  orderId: string;
  customerId: string;
  customerName: string;
  phone: string | null;
  due: string;
  newTime: string | null;
  message: string;
}

export const recommendationRevisions = pgTable("recommendation_revisions", {
  recommendationId: uuid("recommendation_id").notNull().references(() => recommendations.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  actions: jsonb("actions").$type<PlanAction[]>().notNull(),
  impact: jsonb("impact").$type<Record<string, unknown>>().notNull(),
  rationale: text("rationale").notNull().default(""),
  customerCalls: jsonb("customer_calls").$type<CustomerCall[]>().notNull().default([]),
  editedBy: text("edited_by"),
  createdAt: createdAt(),
}, t => [primaryKey({ columns: [t.recommendationId, t.revision] })]);

export const tasks = pgTable("tasks", {
  id: text("id").primaryKey(),
  recommendationId: uuid("recommendation_id"),
  actionId: text("action_id"),
  assigneeId: text("assignee_id").notNull(),
  title: text("title").notNull(),
  kind: text("kind").notNull().default("task"),
  instructions: text("instructions").notNull(),
  dueAt: text("due_at"),
  status: text("status", { enum: ["sent", "acknowledged", "in_progress", "done", "blocked", "cancelled"] }).notNull().default("sent"),
  blockedReason: text("blocked_reason"),
  /** The shipment an approved transfer/buy created, so Done can mark it in transit. */
  shipmentId: text("shipment_id"),
  orderIds: jsonb("order_ids").$type<string[]>().notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  employeeId: text("employee_id").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  taskId: text("task_id"),
  link: text("link"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: createdAt(),
}, t => [index("notifications_employee_idx").on(t.employeeId, t.createdAt)]);

export const outbox = pgTable("outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  channel: text("channel").notNull().default("email"),
  toEmail: text("to_email").notNull(),
  toName: text("to_name"),
  subject: text("subject").notNull(),
  bodyText: text("body_text").notNull(),
  bodyHtml: text("body_html"),
  status: text("status", { enum: ["recorded", "sent", "failed"] }).notNull().default("recorded"),
  providerId: text("provider_id"),
  error: text("error"),
  taskId: text("task_id"),
  createdAt: createdAt(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
});

export const auditLog = pgTable("audit_log", {
  id: serial("id").primaryKey(),
  actorId: text("actor_id"),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  before: jsonb("before"),
  after: jsonb("after"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
});

export const imports = pgTable("imports", {
  id: uuid("id").primaryKey().defaultRandom(),
  target: text("target"),
  filename: text("filename").notNull(),
  rowsTotal: integer("rows_total").notNull().default(0),
  rowsOk: integer("rows_ok").notNull().default(0),
  rowsFailed: integer("rows_failed").notNull().default(0),
  mapping: jsonb("mapping").$type<Record<string, string>>(),
  errors: jsonb("errors").$type<unknown[]>().notNull().default([]),
  status: text("status", { enum: ["pending", "previewed", "committed", "failed"] }).notNull().default("pending"),
  /** The raw CSV, kept until commit (≤ 5 MB). */
  content: text("content"),
  employeeId: text("employee_id"),
  conversationId: uuid("conversation_id"),
  createdAt: createdAt(),
});

/**
 * CSV import (docs/04 "Import"): which tables can be imported, which columns each one has, how a
 * file's headers are matched to them, and how every row is checked. Pure (no Node, no database), so
 * the preview, the commit and the agent's tools all use the same rules. The caller passes the rows
 * that already exist (`ImportRefs`) so names can be matched to ids and new rows told from updates.
 */
import { isLocalTime } from "./time.ts";

export const IMPORT_TARGETS = ["customers", "orders", "inventory", "suppliers", "supplier_products", "employees"] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];

export const IMPORT_TARGET_LABEL: Record<ImportTarget, string> = {
  customers: "Customers", orders: "Orders", inventory: "Inventory", suppliers: "Suppliers", supplier_products: "Supplier products", employees: "Employees",
};

export const IMPORT_LIMITS = { maxBytes: 5 * 1024 * 1024, maxRows: 50_000, batch: 500, maxErrors: 50, previewRows: 5, viewRows: 200 } as const;

export interface ImportField {
  key: string;
  label: string;
  /** Must be mapped and non-empty (unless `fallback` says a default exists). */
  required: boolean;
  /** Other header names people use for it (matched ignoring case, spaces, punctuation). */
  synonyms: string[];
  hint?: string;
}

const f = (key: string, label: string, required: boolean, synonyms: string[], hint?: string): ImportField => ({ key, label, required, synonyms, hint });

export const IMPORT_FIELDS: Record<ImportTarget, ImportField[]> = {
  customers: [
    f("id", "Id", false, ["customer id", "customer code", "account id", "code"], "Leave out to match by name"),
    f("name", "Name", true, ["company", "account", "customer name", "customer", "client", "organisation", "organization"]),
    f("tier", "Tier", false, ["segment", "class", "category", "customer tier", "grade"], "strategic, key or standard"),
    f("customerSince", "Customer since", false, ["since", "created", "first order", "first order date", "customer since", "joined", "onboarded"]),
    f("lifetimeRevenue", "Lifetime revenue", false, ["revenue", "lifetime value", "ltv", "total revenue", "sales"]),
    f("marginPct", "Margin %", false, ["margin", "gm%", "gross margin", "margin pct"]),
    f("contactName", "Contact", false, ["contact", "contact person", "contact name", "poc"]),
    f("phone", "Phone", false, ["mobile", "contact no", "contact number", "telephone", "phone number", "cell"]),
    f("email", "Email", false, ["e-mail", "email address", "mail"]),
    f("preferredChannel", "Preferred channel", false, ["channel", "contact preference", "prefers"]),
    f("notes", "Notes", false, ["remarks", "comments", "note"]),
  ],
  orders: [
    f("id", "Id", false, ["order id", "order no", "order number", "po", "reference"], "Leave out to create new ids"),
    f("customer", "Customer", true, ["customer id", "customer name", "client", "account", "company"], "A customer id or name"),
    f("product", "Product", false, ["sku", "item", "product id", "product name", "article"], "A product id, SKU or name; optional when there is one product"),
    f("location", "Pickup location", true, ["shop", "store", "location id", "pickup", "pickup shop", "branch", "destination"], "A location id or name"),
    f("units", "Units", true, ["qty", "quantity", "pieces", "pcs", "count"]),
    f("due", "Due", true, ["deadline", "due date", "due by", "promised", "pickup time", "needed by", "date"], "Like 2027-03-26 12:00"),
    f("unitPrice", "Unit price", false, ["price", "rate", "unit rate", "price per unit"], "Defaults to the product's price"),
    f("latePenaltyPerDay", "Late penalty per day", false, ["penalty", "late fee", "penalty per day"]),
    f("kind", "Kind", false, ["type", "order type", "fulfilment"], "pickup or delivery"),
    f("locked", "Locked", false, ["firm", "committed", "fixed"]),
    f("notes", "Notes", false, ["remarks", "comments", "note"]),
  ],
  inventory: [
    f("location", "Location", true, ["location id", "warehouse", "shop", "store", "site", "branch"], "A location id or name"),
    f("product", "Product", false, ["sku", "item", "product id", "product name", "article"], "A product id, SKU or name; optional when there is one product"),
    f("onHand", "On hand", true, ["stock", "quantity", "qty", "units", "on hand", "in stock", "available"]),
    f("reserved", "Reserved", false, ["allocated", "committed", "held"]),
    f("safetyStock", "Safety stock", false, ["safety", "min stock", "minimum", "buffer", "reorder level"]),
  ],
  suppliers: [
    f("id", "Id", false, ["supplier id", "vendor id", "code"], "Leave out to match by name"),
    f("name", "Name", true, ["supplier", "supplier name", "vendor", "vendor name", "company"]),
    f("kind", "Kind", false, ["type", "role", "primary or backup"], "primary or backup"),
    f("contactName", "Contact", false, ["contact", "contact person", "contact name"]),
    f("phone", "Phone", false, ["mobile", "contact no", "telephone", "phone number"]),
    f("email", "Email", false, ["e-mail", "email address", "mail"]),
    f("city", "City", false, ["town", "location"]),
    f("reliability", "Reliability", false, ["reliability score", "on time", "otd", "on-time %", "score"], "0 to 1, or a percentage"),
    f("status", "Status", false, ["state", "active"], "active, paused or blocked"),
    f("notes", "Notes", false, ["remarks", "comments", "note"]),
  ],
  supplier_products: [
    f("supplier", "Supplier", true, ["supplier id", "supplier name", "vendor"], "A supplier id or name"),
    f("product", "Product", false, ["sku", "item", "product id", "product name", "article"], "A product id, SKU or name; optional when there is one product"),
    f("unitCost", "Unit cost", true, ["cost", "price", "rate", "cost per unit", "unit price"]),
    f("leadTimeHours", "Lead time (hours)", true, ["lead time", "lead hours", "delivery hours", "lead time hours", "lt"]),
    f("capacityPerDay", "Capacity per day", true, ["capacity", "daily capacity", "max per day", "units per day"]),
    f("minOrderQty", "Minimum order", false, ["moq", "min order", "minimum order quantity", "min qty"]),
    f("destinations", "Destinations", true, ["delivers to", "ships to", "locations", "deliver to", "destination"], "Location ids or names separated by ; or |"),
  ],
  employees: [
    f("id", "Id", false, ["employee id", "staff id", "code"], "Leave out to match by name"),
    f("name", "Name", true, ["employee", "employee name", "staff", "staff name", "full name"]),
    f("role", "Role", true, ["job", "job title", "position", "designation", "title"], "manager, purchasing, warehouse supervisor, driver or shop staff"),
    f("location", "Location", false, ["location id", "site", "base", "shop", "warehouse", "branch"], "A location id or name"),
    f("phone", "Phone", false, ["mobile", "contact no", "telephone", "phone number"]),
    f("email", "Email", false, ["e-mail", "email address", "mail"]),
    f("onShift", "On shift", false, ["on duty", "available", "working", "shift"]),
    f("skills", "Skills", false, ["skill", "can do", "abilities"], "Separated by ; or |"),
  ],
};

/** Rows that already exist: used to match names to ids and to tell a new row from an update. */
export interface ImportRefs {
  today: string;
  customers: { id: string; name: string }[];
  products: { id: string; name: string; sku: string; unitPrice: number }[];
  locations: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  employees: { id: string; name: string }[];
  orderIds: string[];
  inventoryKeys: string[];
  supplierProductKeys: string[];
}

export interface ImportedRow {
  /** Line in the file (the header is line 1). */
  line: number;
  /** Primary key as stored ("id" or "locationId:productId"). */
  key: string;
  isNew: boolean;
  /** Only the fields the file gave (plus defaults for a new row), by database column. */
  values: Record<string, unknown>;
  /** What the preview table shows, by field key. */
  preview: Record<string, string | number | boolean | null>;
}
export interface ImportIssue { line: number; field?: string; message: string }
export interface MapResult { rows: ImportedRow[]; errors: ImportIssue[]; unmappedRequired: string[] }

/** Header text compared ignoring case, spaces and punctuation: "Customer Since" = "customer_since". */
export function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9%]+/g, "");
}

/** Guess which file column feeds which field: exact field names first, then synonyms. Each column is used once. */
export function guessMapping(target: ImportTarget, headers: string[]): Record<string, string> {
  const fields = IMPORT_FIELDS[target];
  const normHeaders = headers.map(h => ({ header: h, norm: normHeader(h) }));
  const mapping: Record<string, string> = {};
  const used = new Set<string>();
  const claim = (pick: (field: ImportField) => string[]) => {
    for (const field of fields) {
      if (used.has(field.key)) continue;
      const names = pick(field).map(normHeader);
      const hit = normHeaders.find(h => h.norm && !mapping[h.header] && names.includes(h.norm));
      if (hit) {
        mapping[hit.header] = field.key;
        used.add(field.key);
      }
    }
  };
  claim(field => [field.key, field.label]);
  claim(field => field.synonyms);
  return mapping;
}

/** Which table a file most looks like (the one whose columns it matches best), or null. */
export function guessTarget(headers: string[]): { target: ImportTarget | null; matched: number } {
  let best: { target: ImportTarget | null; score: number; matched: number } = { target: null, score: 0, matched: 0 };
  for (const target of IMPORT_TARGETS) {
    const mapping = guessMapping(target, headers);
    const keys = new Set(Object.values(mapping));
    const required = IMPORT_FIELDS[target].filter(x => x.required);
    const matched = keys.size;
    const score = matched + required.filter(x => keys.has(x.key)).length * 2 - required.filter(x => !keys.has(x.key)).length;
    if (matched && score > best.score) best = { target, score, matched };
  }
  return { target: best.target, matched: best.matched };
}

export function isImportTarget(value: string): value is ImportTarget {
  return (IMPORT_TARGETS as readonly string[]).includes(value);
}

/** Problems with a mapping before any row is read: unknown fields, one field fed twice, a required field left out. */
export function checkMapping(target: ImportTarget, headers: string[], mapping: Record<string, string>, refs?: Pick<ImportRefs, "products">): string[] {
  const fields = IMPORT_FIELDS[target];
  const keys = new Set(fields.map(x => x.key));
  const problems: string[] = [];
  const seen = new Map<string, string>();
  for (const [header, key] of Object.entries(mapping)) {
    if (!headers.includes(header)) problems.push(`The file has no column "${header}".`);
    else if (!keys.has(key)) problems.push(`"${key}" is not a ${IMPORT_TARGET_LABEL[target]} field. Fields: ${fields.map(x => x.key).join(", ")}.`);
    else if (seen.has(key)) problems.push(`Both "${seen.get(key)}" and "${header}" are mapped to ${key}.`);
    else seen.set(key, header);
  }
  for (const field of fields) if (field.required && !seen.has(field.key)) problems.push(`No column is mapped to the required field "${field.label}" (${field.key}).`);
  if (refs && !seen.has("product") && fields.some(x => x.key === "product") && refs.products.length !== 1) problems.push(`No column is mapped to "Product" and there is more than one product.`);
  return problems;
}

// ---------------------------------------------------------------------------------------------
// Row checks

const blank = (v: string | undefined): boolean => v === undefined || v.trim() === "";
const clean = (v: string): string => v.trim();

class RowFail extends Error {
  constructor(public field: string, message: string) {
    super(message);
  }
}

function toInt(field: string, raw: string, opts: { min?: number; max?: number } = {}): number {
  const text = raw.replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "").replace(/%$/, "");
  const n = Number(text);
  if (!text || !Number.isFinite(n)) throw new RowFail(field, `"${raw}" is not a number`);
  if (!Number.isInteger(n)) throw new RowFail(field, `"${raw}" must be a whole number`);
  if (n < (opts.min ?? 0)) throw new RowFail(field, `"${raw}" must be at least ${opts.min ?? 0}`);
  if (opts.max !== undefined && n > opts.max) throw new RowFail(field, `"${raw}" must be at most ${opts.max}`);
  return n;
}

function toBool(field: string, raw: string): boolean {
  const v = raw.trim().toLowerCase();
  if (["yes", "y", "true", "1", "on", "locked", "firm"].includes(v)) return true;
  if (["no", "n", "false", "0", "off", "unlocked"].includes(v)) return false;
  throw new RowFail(field, `"${raw}" is not yes or no`);
}

function toEmail(field: string, raw: string): string {
  const v = raw.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new RowFail(field, `"${raw}" is not an email address`);
  return v;
}

const pad = (n: string | number) => String(n).padStart(2, "0");

/** 2027, 2027-03-26, 26/03/2027 or 26-03-2027 → "2027" or "2027-03-26". */
function toDateOnly(field: string, raw: string): string {
  const v = raw.trim();
  let m = v.match(/^(\d{4})$/);
  if (m) return m[1]!;
  m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2]!)}-${pad(m[3]!)}`;
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (m) return `${m[3]}-${pad(m[2]!)}-${pad(m[1]!)}`;
  throw new RowFail(field, `"${raw}" is not a date (use 2027-03-26 or 26/03/2027)`);
}

/** "2027-03-26 12:00", "2027-03-26T12:00" or "26/03/2027 12:00" → "2027-03-26T12:00"; a date alone means 09:00. */
function toLocalTime(field: string, raw: string): string {
  const v = raw.trim();
  const dateRaw = v.match(/^(\S+)(?:[ T]+(\d{1,2}):(\d{2}))?/);
  if (!dateRaw) throw new RowFail(field, `"${raw}" is not a date and time`);
  const date = toDateOnly(field, dateRaw[1]!);
  if (date.length !== 10) throw new RowFail(field, `"${raw}" needs a day, like 2027-03-26 12:00`);
  const out = `${date}T${pad(dateRaw[2] ?? "09")}:${dateRaw[3] ?? "00"}`;
  if (!isLocalTime(out)) throw new RowFail(field, `"${raw}" is not a valid date and time`);
  return out;
}

function oneOf<T extends string>(field: string, raw: string, allowed: readonly T[], aliases: Record<string, T> = {}): T {
  const v = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const hit = (allowed as readonly string[]).includes(v) ? (v as T) : aliases[v];
  if (!hit) throw new RowFail(field, `"${raw}" must be one of ${allowed.join(", ")}`);
  return hit;
}

const list = (raw: string): string[] => raw.split(/[;|]/).map(x => x.trim()).filter(Boolean);

function find<T extends { id: string; name: string }>(items: T[], raw: string, extra?: (x: T) => string[]): T | null {
  const v = raw.trim().toLowerCase();
  return items.find(x => x.id.toLowerCase() === v) ?? items.find(x => x.name.toLowerCase() === v) ?? items.find(x => (extra?.(x) ?? []).some(e => e.toLowerCase() === v)) ?? null;
}

function slugId(prefix: string, name: string, taken: Set<string>): string {
  const base = `${prefix}-${name.toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24) || "NEW"}`;
  let id = base;
  for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${base}-${n}`;
  return id;
}

type Raw = Record<string, string>;
interface Built { key: string; isNew: boolean; values: Record<string, unknown>; preview: Record<string, string | number | boolean | null> }
type Builder = (raw: Raw, ctx: BuildContext) => Built;

interface BuildContext {
  refs: ImportRefs;
  /** Ids in use: existing rows plus rows earlier in this file. */
  taken: Set<string>;
  orderSeq: { next: number };
}

const get = (raw: Raw, key: string): string | undefined => (blank(raw[key]) ? undefined : clean(raw[key]!));
const need = (raw: Raw, key: string, label: string): string => {
  const v = get(raw, key);
  if (v === undefined) throw new RowFail(key, `${label} is empty`);
  return v;
};

function setIf<T>(values: Record<string, unknown>, preview: Built["preview"], column: string, key: string, raw: string | undefined, convert: (v: string) => T): void {
  if (raw === undefined) return;
  const value = convert(raw);
  values[column] = value;
  preview[key] = Array.isArray(value) ? value.join(", ") : (value as string | number | boolean);
}

function productOf(raw: Raw, refs: ImportRefs) {
  const v = get(raw, "product");
  if (v === undefined) {
    if (refs.products.length === 1) return refs.products[0]!;
    throw new RowFail("product", "Product is empty");
  }
  const p = find(refs.products, v, x => [x.sku]);
  if (!p) throw new RowFail("product", `No product "${v}"`);
  return p;
}

function locationOf(raw: Raw, key: string, refs: ImportRefs, label: string) {
  const v = need(raw, key, label);
  const l = find(refs.locations, v);
  if (!l) throw new RowFail(key, `No location "${v}"`);
  return l;
}

const BUILDERS: Record<ImportTarget, Builder> = {
  customers(raw, ctx) {
    const name = need(raw, "name", "Name");
    const given = get(raw, "id");
    const existing = given ? ctx.refs.customers.find(c => c.id.toLowerCase() === given.toLowerCase()) : ctx.refs.customers.find(c => c.name.toLowerCase() === name.toLowerCase());
    const id = existing?.id ?? given ?? slugId("C", name, ctx.taken);
    const isNew = !existing;
    const values: Record<string, unknown> = { name };
    const preview: Built["preview"] = { id, name };
    setIf(values, preview, "tier", "tier", get(raw, "tier"), v => oneOf("tier", v, ["strategic", "key", "standard"] as const, { vip: "strategic", platinum: "strategic", gold: "key", silver: "standard", regular: "standard", a: "strategic", b: "key", c: "standard" }));
    setIf(values, preview, "customerSince", "customerSince", get(raw, "customerSince"), v => toDateOnly("customerSince", v));
    setIf(values, preview, "lifetimeRevenue", "lifetimeRevenue", get(raw, "lifetimeRevenue"), v => toInt("lifetimeRevenue", v));
    setIf(values, preview, "marginPct", "marginPct", get(raw, "marginPct"), v => toInt("marginPct", v, { max: 100 }));
    setIf(values, preview, "contactName", "contactName", get(raw, "contactName"), v => v);
    setIf(values, preview, "phone", "phone", get(raw, "phone"), v => v);
    setIf(values, preview, "email", "email", get(raw, "email"), v => toEmail("email", v));
    setIf(values, preview, "preferredChannel", "preferredChannel", get(raw, "preferredChannel"), v => oneOf("preferredChannel", v, ["phone", "email"] as const));
    setIf(values, preview, "notes", "notes", get(raw, "notes"), v => v);
    if (isNew) {
      values.id = id;
      values.tier ??= "standard";
      values.customerSince ??= ctx.refs.today.slice(0, 10);
      preview.tier ??= "standard";
      preview.customerSince ??= ctx.refs.today.slice(0, 10);
    }
    return { key: id, isNew, values, preview };
  },

  orders(raw, ctx) {
    const customerRaw = need(raw, "customer", "Customer");
    const customer = find(ctx.refs.customers, customerRaw);
    if (!customer) throw new RowFail("customer", `No customer "${customerRaw}"`);
    const product = productOf(raw, ctx.refs);
    const location = locationOf(raw, "location", ctx.refs, "Pickup location");
    const units = toInt("units", need(raw, "units", "Units"), { min: 1 });
    const due = toLocalTime("due", need(raw, "due", "Due"));
    const given = get(raw, "id");
    const existing = given ? ctx.refs.orderIds.find(o => o.toLowerCase() === given.toLowerCase()) : undefined;
    let id = existing ?? given;
    if (!id) {
      do id = `ORD-${String(ctx.orderSeq.next++).padStart(4, "0")}`;
      while (ctx.taken.has(id.toLowerCase()));
    }
    const isNew = !existing;
    const values: Record<string, unknown> = { customerId: customer.id, productId: product.id, locationId: location.id, units, due };
    const preview: Built["preview"] = { id, customer: customer.name, product: product.name, location: location.name, units, due: due.replace("T", " ") };
    setIf(values, preview, "unitPrice", "unitPrice", get(raw, "unitPrice"), v => toInt("unitPrice", v));
    setIf(values, preview, "latePenaltyPerDay", "latePenaltyPerDay", get(raw, "latePenaltyPerDay"), v => toInt("latePenaltyPerDay", v));
    setIf(values, preview, "kind", "kind", get(raw, "kind"), v => oneOf("kind", v, ["pickup", "delivery"] as const));
    setIf(values, preview, "locked", "locked", get(raw, "locked"), v => toBool("locked", v));
    setIf(values, preview, "notes", "notes", get(raw, "notes"), v => v);
    if (isNew) {
      values.id = id;
      if (values.unitPrice === undefined) {
        values.unitPrice = product.unitPrice;
        preview.unitPrice = product.unitPrice;
      }
    }
    return { key: id, isNew, values, preview };
  },

  inventory(raw, ctx) {
    const location = locationOf(raw, "location", ctx.refs, "Location");
    const product = productOf(raw, ctx.refs);
    const key = `${location.id}:${product.id}`;
    const isNew = !ctx.refs.inventoryKeys.includes(key);
    const values: Record<string, unknown> = { locationId: location.id, productId: product.id, onHand: toInt("onHand", need(raw, "onHand", "On hand")) };
    const preview: Built["preview"] = { location: location.name, product: product.name, onHand: values.onHand as number };
    setIf(values, preview, "reserved", "reserved", get(raw, "reserved"), v => toInt("reserved", v));
    setIf(values, preview, "safetyStock", "safetyStock", get(raw, "safetyStock"), v => toInt("safetyStock", v));
    return { key, isNew, values, preview };
  },

  suppliers(raw, ctx) {
    const name = need(raw, "name", "Name");
    const given = get(raw, "id");
    const existing = given ? ctx.refs.suppliers.find(s => s.id.toLowerCase() === given.toLowerCase()) : ctx.refs.suppliers.find(s => s.name.toLowerCase() === name.toLowerCase());
    const id = existing?.id ?? given ?? slugId("S", name, ctx.taken);
    const isNew = !existing;
    const values: Record<string, unknown> = { name };
    const preview: Built["preview"] = { id, name };
    setIf(values, preview, "kind", "kind", get(raw, "kind"), v => oneOf("kind", v, ["primary", "backup"] as const));
    setIf(values, preview, "contactName", "contactName", get(raw, "contactName"), v => v);
    setIf(values, preview, "phone", "phone", get(raw, "phone"), v => v);
    setIf(values, preview, "email", "email", get(raw, "email"), v => toEmail("email", v));
    setIf(values, preview, "city", "city", get(raw, "city"), v => v);
    setIf(values, preview, "reliability", "reliability", get(raw, "reliability"), v => {
      const n = Number(v.replace(/%$/, ""));
      if (!Number.isFinite(n) || n < 0) throw new RowFail("reliability", `"${v}" is not a score`);
      const score = n > 1 ? n / 100 : n;
      if (score > 1) throw new RowFail("reliability", `"${v}" must be between 0 and 1 (or 0% to 100%)`);
      return Math.round(score * 100) / 100;
    });
    setIf(values, preview, "status", "status", get(raw, "status"), v => oneOf("status", v, ["active", "paused", "blocked"] as const, { yes: "active", no: "paused", true: "active", false: "paused" }));
    setIf(values, preview, "notes", "notes", get(raw, "notes"), v => v);
    if (isNew) {
      values.id = id;
      values.kind ??= "backup";
      preview.kind ??= "backup";
    }
    return { key: id, isNew, values, preview };
  },

  supplier_products(raw, ctx) {
    const supplierRaw = need(raw, "supplier", "Supplier");
    const supplier = find(ctx.refs.suppliers, supplierRaw);
    if (!supplier) throw new RowFail("supplier", `No supplier "${supplierRaw}"`);
    const product = productOf(raw, ctx.refs);
    const destinations = list(need(raw, "destinations", "Destinations")).map(d => {
      const l = find(ctx.refs.locations, d);
      if (!l) throw new RowFail("destinations", `No location "${d}"`);
      return l;
    });
    if (!destinations.length) throw new RowFail("destinations", "Destinations is empty");
    const key = `${supplier.id}:${product.id}`;
    const values: Record<string, unknown> = {
      supplierId: supplier.id, productId: product.id, destinations: destinations.map(d => d.id),
      unitCost: toInt("unitCost", need(raw, "unitCost", "Unit cost")),
      leadTimeHours: toInt("leadTimeHours", need(raw, "leadTimeHours", "Lead time")),
      capacityPerDay: toInt("capacityPerDay", need(raw, "capacityPerDay", "Capacity per day")),
    };
    const preview: Built["preview"] = { supplier: supplier.name, product: product.name, unitCost: values.unitCost as number, leadTimeHours: values.leadTimeHours as number, capacityPerDay: values.capacityPerDay as number, destinations: destinations.map(d => d.name).join(", ") };
    setIf(values, preview, "minOrderQty", "minOrderQty", get(raw, "minOrderQty"), v => toInt("minOrderQty", v, { min: 1 }));
    return { key, isNew: !ctx.refs.supplierProductKeys.includes(key), values, preview };
  },

  employees(raw, ctx) {
    const name = need(raw, "name", "Name");
    const given = get(raw, "id");
    const existing = given ? ctx.refs.employees.find(e => e.id.toLowerCase() === given.toLowerCase()) : ctx.refs.employees.find(e => e.name.toLowerCase() === name.toLowerCase());
    const id = existing?.id ?? given ?? slugId("E", name, ctx.taken);
    const isNew = !existing;
    const values: Record<string, unknown> = { name };
    const preview: Built["preview"] = { id, name };
    setIf(values, preview, "role", "role", need(raw, "role", "Role"), v => oneOf("role", v, ["manager", "purchasing", "warehouse_supervisor", "driver", "shop_staff"] as const, {
      supervisor: "warehouse_supervisor", warehouse: "warehouse_supervisor", warehouse_manager: "warehouse_supervisor", shop: "shop_staff", shopkeeper: "shop_staff", staff: "shop_staff", buyer: "purchasing", procurement: "purchasing", operations_manager: "manager",
    }));
    const locationRaw = get(raw, "location");
    if (locationRaw !== undefined) {
      const l = find(ctx.refs.locations, locationRaw);
      if (!l) throw new RowFail("location", `No location "${locationRaw}"`);
      values.locationId = l.id;
      preview.location = l.name;
    }
    setIf(values, preview, "phone", "phone", get(raw, "phone"), v => v);
    setIf(values, preview, "email", "email", get(raw, "email"), v => toEmail("email", v));
    setIf(values, preview, "onShift", "onShift", get(raw, "onShift"), v => toBool("onShift", v));
    setIf(values, preview, "skills", "skills", get(raw, "skills"), list);
    if (isNew) {
      values.id = id;
      values.onShift ??= true;
      preview.onShift ??= true;
    }
    return { key: id, isNew, values, preview };
  },
};

/**
 * Check every row. `rows` are the file's rows keyed by header, `mapping` is header → field key.
 * Rows that fail are reported (line number, field, reason) and left out; the rest are returned
 * ready to write. A row that repeats an earlier row's key is an error, not a silent overwrite.
 */
export function mapRows(target: ImportTarget, rows: Record<string, string>[], mapping: Record<string, string>, refs: ImportRefs): MapResult {
  const fields = IMPORT_FIELDS[target];
  const mapped = new Set(Object.values(mapping));
  const unmappedRequired = fields.filter(x => x.required && !mapped.has(x.key)).map(x => x.key);
  const out: MapResult = { rows: [], errors: [], unmappedRequired };
  if (unmappedRequired.length) return out;

  const taken = new Set<string>([...refs.customers, ...refs.suppliers, ...refs.employees].map(x => x.id.toLowerCase()).concat(refs.orderIds.map(x => x.toLowerCase())));
  const ctx: BuildContext = { refs, taken, orderSeq: { next: refs.orderIds.length + 1 } };
  const seen = new Map<string, number>();
  const seenNames = new Map<string, number>();
  rows.forEach((row, i) => {
    const line = i + 2;
    const raw: Raw = {};
    for (const [header, key] of Object.entries(mapping)) raw[key] = row[header] ?? "";
    if (Object.values(raw).every(v => blank(v))) return; // a blank line
    try {
      const built = BUILDERS[target](raw, ctx);
      const earlier = seen.get(built.key.toLowerCase());
      if (earlier !== undefined) throw new RowFail(fields[0]!.key, `Repeats line ${earlier} (same ${target === "inventory" || target === "supplier_products" ? "pair" : "id or name"})`);
      const nameKey = typeof built.preview.name === "string" ? built.preview.name.toLowerCase() : null;
      if (nameKey && seenNames.has(nameKey)) throw new RowFail("name", `Repeats line ${seenNames.get(nameKey)} (same name)`);
      if (nameKey) seenNames.set(nameKey, line);
      seen.set(built.key.toLowerCase(), line);
      if (built.isNew && typeof built.values.id === "string") ctx.taken.add(built.values.id.toLowerCase());
      out.rows.push({ line, key: built.key, isNew: built.isNew, values: built.values, preview: built.preview });
    } catch (error) {
      if (!(error instanceof RowFail)) throw error;
      out.errors.push({ line, field: error.field, message: error.message });
    }
  });
  return out;
}

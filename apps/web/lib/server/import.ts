import "server-only";
import Papa from "papaparse";
import { customers, desc, employees, eq, getDb, imports, inventory, loadSettings, locations, messages, orders, products, suppliers, supplierProducts, type Db, type Tx } from "@sto/db";
import {
  checkMapping, guessMapping, guessTarget, IMPORT_FIELDS, IMPORT_LIMITS, IMPORT_TARGET_LABEL, IMPORT_TARGETS, isImportTarget, mapRows,
  type EmployeeRole, type ImportRefs, type ImportTarget, type MapResult,
} from "@sto/shared";
import { badRequest, forbidden, notFound } from "@/lib/http";
import type { SessionEmployee } from "./session";
import { auditWrite, operationalWrite } from "./writes";

/**
 * CSV import (docs/04 "Import"): one path for the Data → Import page and the chat attachment.
 * Upload keeps the raw file in `imports`; preview parses it, matches columns and checks every row;
 * commit writes the valid rows in batches inside one transaction and reports the rest.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Who may import which table (the same people who can edit it on the Data tabs). */
const TARGET_ROLES: Record<ImportTarget, EmployeeRole[]> = {
  customers: ["manager"], orders: ["manager"], inventory: ["manager"], employees: ["manager"],
  suppliers: ["manager", "purchasing"], supplier_products: ["manager", "purchasing"],
};

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
}

/** Parse a CSV: header row required, repeated headers made unique, blank lines skipped, limits enforced. */
export function parseCsv(content: string): ParsedCsv {
  if (Buffer.byteLength(content, "utf8") > IMPORT_LIMITS.maxBytes) throw badRequest("That file is larger than 5 MB. Import it in smaller pieces.");
  if (!content.trim()) throw badRequest("The file is empty: it has no header row.");
  const seen = new Map<string, number>();
  const result = Papa.parse<Record<string, string>>(content.replace(/^﻿/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: header => {
      const base = header.trim() || "column";
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      return n === 1 ? base : `${base} (${n})`;
    },
  });
  const fatal = result.errors.find(e => e.type === "Quotes" || e.type === "Delimiter");
  if (fatal && !result.data.length) throw badRequest(`This does not look like a CSV file (${fatal.message}).`);
  const headers = (result.meta.fields ?? []).filter(Boolean);
  if (!headers.length) throw badRequest("The file has no header row.");
  if (!result.data.length) throw badRequest("The file has a header but no rows.");
  if (result.data.length > IMPORT_LIMITS.maxRows) throw badRequest(`The file has ${result.data.length.toLocaleString("en-IN")} rows; the limit is ${IMPORT_LIMITS.maxRows.toLocaleString("en-IN")}.`);
  return { headers, rows: result.data.map(r => Object.fromEntries(headers.map(h => [h, String(r[h] ?? "")]))) };
}

type Reader = Db | Tx;

async function loadRefs(db: Reader): Promise<ImportRefs> {
  const [c, p, l, s, e, o, inv, sp] = await Promise.all([
    db.select({ id: customers.id, name: customers.name }).from(customers),
    db.select({ id: products.id, name: products.name, sku: products.sku, unitPrice: products.unitPrice }).from(products),
    db.select({ id: locations.id, name: locations.name }).from(locations),
    db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers),
    db.select({ id: employees.id, name: employees.name }).from(employees),
    db.select({ id: orders.id }).from(orders),
    db.select({ locationId: inventory.locationId, productId: inventory.productId }).from(inventory),
    db.select({ supplierId: supplierProducts.supplierId, productId: supplierProducts.productId }).from(supplierProducts),
  ]);
  const settings = await loadSettings(db as Db);
  return {
    today: settings.horizonStart,
    customers: c, products: p, locations: l, suppliers: s, employees: e,
    orderIds: o.map(x => x.id),
    inventoryKeys: inv.map(x => `${x.locationId}:${x.productId}`),
    supplierProductKeys: sp.map(x => `${x.supplierId}:${x.productId}`),
  };
}

type ImportRow = typeof imports.$inferSelect;

async function loadImport(db: Reader, id: string, employee: SessionEmployee): Promise<ImportRow> {
  if (!UUID.test(id)) throw notFound("No such import.");
  const [row] = await db.select().from(imports).where(eq(imports.id, id));
  if (!row) throw notFound("No such import.");
  if (row.employeeId !== employee.id && employee.role !== "manager") throw forbidden("This upload belongs to someone else.");
  return row;
}

export interface UploadResult {
  importId: string;
  filename: string;
  rowCount: number;
  headers: string[];
  sample: Record<string, string>[];
  guessedTarget: ImportTarget | null;
}

/** Keep an uploaded CSV as `pending` (the chat attachment path and the Import page both start here). */
export async function createUpload(input: { filename: string; content: string; conversationId?: string | null }, employee: SessionEmployee, db?: Db): Promise<UploadResult> {
  const database = db ?? (await getDb());
  const filename = input.filename.trim().slice(0, 200) || "upload.csv";
  const parsed = parseCsv(input.content);
  const guess = guessTarget(parsed.headers);
  const [row] = await database
    .insert(imports)
    .values({ filename, content: input.content, rowsTotal: parsed.rows.length, status: "pending", employeeId: employee.id, conversationId: input.conversationId ?? null, target: guess.target })
    .returning();
  return { importId: row!.id, filename, rowCount: parsed.rows.length, headers: parsed.headers, sample: parsed.rows.slice(0, IMPORT_LIMITS.previewRows), guessedTarget: guess.target };
}

/** What the agent sees of an upload: headers, a few rows, the row count and a guess. Never the whole file. */
export async function inspectUpload(importId: string, employee: SessionEmployee, db?: Db) {
  const database = db ?? (await getDb());
  const row = await loadImport(database, importId, employee);
  if (!row.content) throw badRequest("This upload has no file content.");
  const parsed = parseCsv(row.content);
  const guess = guessTarget(parsed.headers);
  return {
    importId: row.id,
    filename: row.filename,
    status: row.status,
    rowCount: parsed.rows.length,
    headers: parsed.headers,
    sample: parsed.rows.slice(0, IMPORT_LIMITS.previewRows),
    guessedTarget: guess.target,
    guessedMapping: guess.target ? guessMapping(guess.target, parsed.headers) : null,
    targets: IMPORT_TARGETS.map(t => ({ target: t, fields: IMPORT_FIELDS[t].map(f => ({ key: f.key, required: f.required })) })),
  };
}

export interface PreviewInput { importId: string; target?: string | null; mapping?: Record<string, string> | null }

export interface ImportPreview {
  importId: string;
  filename: string;
  status: ImportRow["status"];
  target: ImportTarget | null;
  targetLabel: string | null;
  headers: string[];
  rowCount: number;
  mapping: Record<string, string>;
  fields: { key: string; label: string; required: boolean; hint: string | null }[];
  targets: { value: ImportTarget; label: string }[];
  /** Why this cannot be imported yet (target not chosen, a required field unmapped, ...). */
  problems: string[];
  sample: Record<string, string>[];
  previewColumns: { key: string; label: string }[];
  previewRows: { isNew: boolean; line: number; values: Record<string, string | number | boolean | null> }[];
  rowsOk: number;
  rowsFailed: number;
  newCount: number;
  updateCount: number;
  errors: { line: number; field?: string; message: string }[];
  /** Set once committed. */
  result: { inserted: number; updated: number; failed: number } | null;
}

interface Checked { preview: ImportPreview; mapped: MapResult | null; target: ImportTarget | null; mapping: Record<string, string>; parsed: ParsedCsv }

async function check(db: Reader, row: ImportRow, input: { target?: string | null; mapping?: Record<string, string> | null }): Promise<Checked> {
  if (!row.content) throw badRequest("This upload has no file content.");
  const parsed = parseCsv(row.content);
  const requested = input.target ?? row.target ?? null;
  if (requested && !isImportTarget(requested)) throw badRequest(`"${requested}" cannot be imported. Choose one of: ${IMPORT_TARGETS.join(", ")}.`);
  const target = requested ? (requested as ImportTarget) : guessTarget(parsed.headers).target;
  const targets = IMPORT_TARGETS.map(t => ({ value: t, label: IMPORT_TARGET_LABEL[t] }));
  const base = {
    importId: row.id, filename: row.filename, status: row.status, headers: parsed.headers, rowCount: parsed.rows.length, targets,
    sample: parsed.rows.slice(0, IMPORT_LIMITS.previewRows),
    result: row.status === "committed" ? { inserted: row.rowsOk, updated: 0, failed: row.rowsFailed } : null,
  };
  if (!target) {
    const preview: ImportPreview = { ...base, target: null, targetLabel: null, mapping: {}, fields: [], problems: ["Choose what this file contains (customers, orders, ...)."], previewColumns: [], previewRows: [], rowsOk: 0, rowsFailed: 0, newCount: 0, updateCount: 0, errors: [] };
    return { preview, mapped: null, target: null, mapping: {}, parsed };
  }
  // A mapping saved for another target no longer fits; start again from the guess.
  const usable = input.mapping ?? (row.target === target ? row.mapping : null);
  const mapping = usable ?? guessMapping(target, parsed.headers);
  const refs = await loadRefs(db);
  const problems = checkMapping(target, parsed.headers, mapping, refs);
  const mapped = problems.length ? null : mapRows(target, parsed.rows, mapping, refs);
  const fields = IMPORT_FIELDS[target];
  const used = new Set(Object.values(mapping));
  const previewKeys = new Set<string>();
  for (const r of mapped?.rows.slice(0, IMPORT_LIMITS.previewRows) ?? []) for (const k of Object.keys(r.preview)) previewKeys.add(k);
  const preview: ImportPreview = {
    ...base,
    target,
    targetLabel: IMPORT_TARGET_LABEL[target],
    mapping,
    fields: fields.map(x => ({ key: x.key, label: x.label, required: x.required, hint: x.hint ?? null })),
    problems,
    previewColumns: fields.filter(x => previewKeys.has(x.key) || (used.has(x.key) && !mapped)).map(x => ({ key: x.key, label: x.label })),
    previewRows: (mapped?.rows ?? []).slice(0, IMPORT_LIMITS.previewRows).map(r => ({ isNew: r.isNew, line: r.line, values: r.preview })),
    rowsOk: mapped?.rows.length ?? 0,
    rowsFailed: mapped?.errors.length ?? 0,
    newCount: mapped?.rows.filter(r => r.isNew).length ?? 0,
    updateCount: mapped?.rows.filter(r => !r.isNew).length ?? 0,
    errors: (mapped?.errors ?? []).slice(0, IMPORT_LIMITS.maxErrors),
  };
  return { preview, mapped, target, mapping, parsed };
}

/** Preview an upload: match columns (or use the given mapping), check every row, change nothing. */
export async function previewImport(input: PreviewInput, employee: SessionEmployee, db?: Db): Promise<ImportPreview> {
  const database = db ?? (await getDb());
  const row = await loadImport(database, input.importId, employee);
  if (row.status === "committed") {
    // The raw file is dropped at commit; what is left is the outcome.
    const target = row.target && isImportTarget(row.target) ? row.target : null;
    return {
      importId: row.id, filename: row.filename, status: row.status, target, targetLabel: target ? IMPORT_TARGET_LABEL[target] : null, headers: [], rowCount: row.rowsTotal,
      mapping: row.mapping ?? {}, fields: [], targets: IMPORT_TARGETS.map(t => ({ value: t, label: IMPORT_TARGET_LABEL[t] })), problems: [], sample: [], previewColumns: [], previewRows: [],
      rowsOk: row.rowsOk, rowsFailed: row.rowsFailed, newCount: 0, updateCount: 0, errors: (row.errors as ImportPreview["errors"]).slice(0, IMPORT_LIMITS.maxErrors),
      result: { inserted: row.rowsOk, updated: 0, failed: row.rowsFailed },
    };
  }
  const checked = await check(database, row, input);
  await database
    .update(imports)
    .set({ target: checked.target, mapping: checked.target ? checked.mapping : null, status: checked.target ? "previewed" : "pending", rowsTotal: checked.parsed.rows.length, rowsOk: checked.preview.rowsOk, rowsFailed: checked.preview.rowsFailed, errors: checked.preview.errors })
    .where(eq(imports.id, row.id));
  return { ...checked.preview, status: checked.target ? "previewed" : "pending" };
}

export interface CommitResult { importId: string; target: ImportTarget; inserted: number; updated: number; failed: number; errors: { line: number; field?: string; message: string }[] }

const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

async function writeRows(tx: Tx, target: ImportTarget, rows: MapResult["rows"]): Promise<void> {
  const fresh = rows.filter(r => r.isNew);
  const existing = rows.filter(r => !r.isNew);
  const update = async (table: { id: unknown }, key: string, values: Record<string, unknown>) => {
    const { id: _id, ...set } = values;
    if (Object.keys(set).length) await tx.update(table as never).set(set as never).where(eq((table as { id: never }).id, key as never));
  };
  switch (target) {
    case "customers":
      for (const c of chunks(fresh, IMPORT_LIMITS.batch)) await tx.insert(customers).values(c.map(r => r.values) as never);
      for (const r of existing) await update(customers, r.key, r.values);
      return;
    case "orders":
      for (const c of chunks(fresh, IMPORT_LIMITS.batch)) await tx.insert(orders).values(c.map(r => r.values) as never);
      for (const r of existing) await update(orders, r.key, r.values);
      return;
    case "suppliers":
      for (const c of chunks(fresh, IMPORT_LIMITS.batch)) await tx.insert(suppliers).values(c.map(r => r.values) as never);
      for (const r of existing) await update(suppliers, r.key, r.values);
      return;
    case "employees":
      for (const c of chunks(fresh, IMPORT_LIMITS.batch)) await tx.insert(employees).values(c.map(r => r.values) as never);
      for (const r of existing) await update(employees, r.key, r.values);
      return;
    case "inventory":
      for (const r of rows) {
        const { locationId: _l, productId: _p, ...rest } = r.values;
        await tx.insert(inventory).values(r.values as never).onConflictDoUpdate({ target: [inventory.locationId, inventory.productId], set: { ...rest, updatedAt: new Date() } as never });
      }
      return;
    case "supplier_products":
      for (const r of rows) {
        const { supplierId: _s, productId: _p, ...rest } = r.values;
        await tx.insert(supplierProducts).values(r.values as never).onConflictDoUpdate({ target: [supplierProducts.supplierId, supplierProducts.productId], set: rest as never });
      }
  }
}

/**
 * Write the valid rows (new rows inserted, matching rows updated with only the columns the file
 * gave) in one transaction; rows that failed checks are skipped and reported. Counts as an
 * operational change: it bumps the data version and makes open plan cards stale.
 */
export async function commitImport(input: PreviewInput, employee: SessionEmployee, db?: Db): Promise<CommitResult> {
  const database = db ?? (await getDb());
  const row = await loadImport(database, input.importId, employee);
  if (row.status === "committed") throw badRequest("This file was already imported.");
  const checked = await check(database, row, input);
  const { target } = checked;
  if (!target) throw badRequest("Choose what this file contains first.");
  if (!TARGET_ROLES[target].includes(employee.role)) throw forbidden(`Only ${TARGET_ROLES[target].join(" or ")} can import ${IMPORT_TARGET_LABEL[target].toLowerCase()}.`);
  if (checked.preview.problems.length) throw badRequest(checked.preview.problems[0]!, { problems: checked.preview.problems });
  const mapped = checked.mapped!;
  if (!mapped.rows.length) throw badRequest("None of the rows can be imported.", { errors: mapped.errors.slice(0, IMPORT_LIMITS.maxErrors) });

  const inserted = mapped.rows.filter(r => r.isNew).length;
  const updated = mapped.rows.length - inserted;
  const errors = mapped.errors.slice(0, IMPORT_LIMITS.maxErrors);
  const label = IMPORT_TARGET_LABEL[target].toLowerCase();
  await operationalWrite(employee.id, "import.committed", async tx => {
    await writeRows(tx, target, mapped.rows);
    await tx.update(imports).set({ target, mapping: checked.mapping, status: "committed", rowsTotal: checked.parsed.rows.length, rowsOk: mapped.rows.length, rowsFailed: mapped.errors.length, errors }).where(eq(imports.id, row.id));
    await auditWrite(tx, employee.id, "import.committed", "import", row.id, null, { target, filename: row.filename, inserted, updated, failed: mapped.errors.length });
    if (row.conversationId) {
      const text = `${employee.name} imported ${row.filename}: ${inserted} new and ${updated} updated ${label}${mapped.errors.length ? `, ${mapped.errors.length} rows skipped` : ""}.`;
      await tx.insert(messages).values({ conversationId: row.conversationId, role: "system", content: `[event] ${text}`, parts: [{ type: "event", kind: "import.committed", text }] });
    }
  }, database);
  return { importId: row.id, target, inserted, updated, failed: mapped.errors.length, errors };
}

export interface ImportData {
  importId: string;
  filename: string;
  status: ImportRow["status"];
  targetLabel: string | null;
  createdAt: string;
  rowCount: number;
  headers: string[];
  /** The file's rows (first IMPORT_LIMITS.viewRows); `skipped` carries why a row was not imported. */
  rows: { line: number; cells: Record<string, string>; skipped: string | null }[];
  truncated: boolean;
  rowsOk: number;
  rowsFailed: number;
  /** False for files imported before the file was kept. */
  available: boolean;
}

/** The rows of an uploaded file, for the popup on the Import page's history list. */
export async function getImportData(importId: string, employee: SessionEmployee, db?: Db): Promise<ImportData> {
  const database = db ?? (await getDb());
  const row = await loadImport(database, importId, employee);
  const target = row.target && isImportTarget(row.target) ? row.target : null;
  const base = { importId: row.id, filename: row.filename, status: row.status, targetLabel: target ? IMPORT_TARGET_LABEL[target] : null, createdAt: row.createdAt.toISOString(), rowsOk: row.rowsOk, rowsFailed: row.rowsFailed };
  if (!row.content) return { ...base, rowCount: row.rowsTotal, headers: [], rows: [], truncated: false, available: false };
  const parsed = parseCsv(row.content);
  const why = new Map<number, string>();
  for (const e of (row.errors ?? []) as { line: number; field?: string; message: string }[]) if (!why.has(e.line)) why.set(e.line, `${e.field ? `${e.field}: ` : ""}${e.message}`);
  const shown = parsed.rows.slice(0, IMPORT_LIMITS.viewRows);
  return {
    ...base,
    rowCount: parsed.rows.length,
    headers: parsed.headers,
    rows: shown.map((cells, i) => ({ line: i + 2, cells, skipped: why.get(i + 2) ?? null })),
    truncated: parsed.rows.length > shown.length,
    available: true,
  };
}

/** Recent imports for the Import page's history list. */
export async function listImports(employee: SessionEmployee, db?: Db) {
  const database = db ?? (await getDb());
  const rows = await database
    .select({ id: imports.id, filename: imports.filename, target: imports.target, status: imports.status, rowsTotal: imports.rowsTotal, rowsOk: imports.rowsOk, rowsFailed: imports.rowsFailed, createdAt: imports.createdAt, employeeId: imports.employeeId })
    .from(imports)
    .where(employee.role === "manager" ? undefined : eq(imports.employeeId, employee.id))
    .orderBy(desc(imports.createdAt))
    .limit(20);
  return rows.map(r => ({ ...r, createdAt: r.createdAt.toISOString() }));
}


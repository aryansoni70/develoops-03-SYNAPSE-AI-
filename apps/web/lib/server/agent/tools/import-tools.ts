/**
 * Import tools (docs/06): the agent reads a small sample of an attached CSV and proposes how its
 * columns map onto one table. It never writes: the person confirms the card in the UI, which calls
 * the same commit as the Data → Import page. The agent never sees more than the sample.
 */
import "server-only";
import { checkMapping, IMPORT_FIELDS, isImportTarget } from "@sto/shared";
import { inspectUpload, previewImport } from "../../import";
import { HttpError } from "@/lib/http";
import { defineTool, toolError, type PlannerTool } from "../tools";

export const inspectUploadTool = defineTool("inspect_upload", {
  description:
    "Look at a CSV the user attached (its importId is in their message). Returns the column headers, the first 5 rows, the row count, a guessed table and a guessed column mapping, and the fields of every table you can import into. Call this before propose_import_mapping.",
  step: "Reading your file",
  async run(input, t) {
    try {
      return await inspectUpload(input.importId, t.employee, t.db);
    } catch (error) {
      if (error instanceof HttpError) throw toolError(error.message);
      throw error;
    }
  },
});

export const proposeImportMappingTool = defineTool("propose_import_mapping", {
  description:
    "Propose how the attached CSV's columns map onto one table: target is customers, orders, inventory, suppliers, supplier_products or employees; mapping is { csvHeader: fieldKey } using the exact headers from inspect_upload and the field keys of that table. Shows the user a preview card with the first rows and any bad rows; they confirm it in the UI. The turn ends after this call. Never claim the data was imported.",
  step: "Matching your columns",
  async run(input, t) {
    if (!isImportTarget(input.target)) throw toolError(`"${input.target}" is not a table you can import into. Use one of: customers, orders, inventory, suppliers, supplier_products, employees.`);
    const upload = await inspectUpload(input.importId, t.employee, t.db).catch(error => {
      if (error instanceof HttpError) throw toolError(error.message);
      throw error;
    });
    const refs = { products: (await t.data()).products.map(p => ({ id: p.id, name: p.name, sku: p.sku, unitPrice: p.unitPrice })) };
    const problems = checkMapping(input.target, upload.headers, input.mapping, refs);
    if (problems.length) throw toolError(`${problems.join(" ")} Headers in the file: ${upload.headers.join(", ")}. Fields of ${input.target}: ${IMPORT_FIELDS[input.target].map(f => f.key).join(", ")}.`);
    const preview = await previewImport({ importId: input.importId, target: input.target, mapping: input.mapping }, t.employee, t.db);
    t.emit("import_mapping", { importId: input.importId, target: input.target, mapping: input.mapping });
    t.addPart({ type: "import_mapping", importId: input.importId, target: input.target, mapping: input.mapping });
    return {
      shown: true,
      importId: input.importId,
      target: input.target,
      rowsOk: preview.rowsOk,
      rowsFailed: preview.rowsFailed,
      newRows: preview.newCount,
      updatedRows: preview.updateCount,
      firstErrors: preview.errors.slice(0, 3).map(e => `line ${e.line}${e.field ? ` ${e.field}` : ""}: ${e.message}`),
      note: "The user must confirm the card before anything is saved.",
    };
  },
});

export const IMPORT_TOOLS: PlannerTool[] = [inspectUploadTool, proposeImportMappingTool] as PlannerTool[];

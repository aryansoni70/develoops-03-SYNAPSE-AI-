/**
 * Every tool the planner can call (ported from Aceraa tool-registry.ts). There is no tool that
 * approves, edits operational rows, creates tasks, sends anything or records a disruption
 * (docs/06-tools.md "Tools the agent must not have").
 */
import "server-only";
import type { PlannerTool } from "./tools";
import { ANALYSIS_TOOLS } from "./tools/analysis-tools";
import { IMPORT_TOOLS } from "./tools/import-tools";
import { PLAN_TOOLS } from "./tools/plan-tools";
import { READ_TOOLS } from "./tools/read-tools";
import { UI_TOOLS } from "./tools/ui-tools";

export function createPlannerTools(): PlannerTool[] {
  return [...READ_TOOLS, ...ANALYSIS_TOOLS, ...UI_TOOLS, ...PLAN_TOOLS, ...IMPORT_TOOLS];
}

/** Tool names that must never be offered to the model. */
export const FORBIDDEN_TOOL_PATTERNS = [/approve/i, /reject/i, /^create_task/i, /^send_/i, /^record_disruption/i, /^update_(order|option|inventory|shipment)/i];

import "server-only";
import { z } from "zod";
import { eq, settings, SETTINGS_ID } from "@sto/db";
import { STRATEGY_IDS } from "@sto/shared";
import { badRequest } from "@/lib/http";
import { auditWrite, operationalWrite } from "./writes";

export const settingsPatchSchema = z.object({
  disruptionBudget: z.coerce.number().int().min(0).max(10_000_000),
  defaultStrategy: z.enum(STRATEGY_IDS),
  priorityWeights: z.object({
    tier: z.number().min(0).max(10), tenure: z.number().min(0).max(10), margin: z.number().min(0).max(10),
    value: z.number().min(0).max(10), penalty: z.number().min(0).max(10), locked: z.number().min(0).max(1000),
  }).strict(),
}).partial().strict();

export async function patchSettings(body: unknown, actorId: string) {
  const parsed = settingsPatchSchema.safeParse(body);
  if (!parsed.success) throw badRequest(parsed.error.issues.map(i => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  const patch = parsed.data;
  if (!Object.keys(patch).length) throw badRequest("Nothing to change");
  return operationalWrite(actorId, "settings.updated", async tx => {
    const [before] = await tx.select().from(settings).where(eq(settings.id, SETTINGS_ID));
    await tx.update(settings).set({ ...patch, updatedAt: new Date() } as never).where(eq(settings.id, SETTINGS_ID));
    const changed = Object.fromEntries(Object.keys(patch).map(k => [k, (before as Record<string, unknown>)[k]]));
    await auditWrite(tx, actorId, "settings.updated", "settings", SETTINGS_ID, changed, patch);
    return { ...before, ...patch };
  });
}

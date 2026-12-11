import "server-only";
import { auditLog, desc, employees, getDb, tasks } from "@sto/db";

export interface ActivityItem {
  id: string;
  at: string;
  kind: "audit" | "task";
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string;
  text: string;
  status?: string;
}

const VERB: Record<string, string> = {
  "disruption.recorded": "recorded a disruption",
  "disruption.resolved": "resolved a disruption",
  "settings.updated": "changed settings",
  "orders.created": "added an order",
  "recommendation.approved": "approved a plan",
  "recommendation.rejected": "rejected a plan",
  "task.status": "updated a task",
  "data.reset": "reset the demo data",
};

function changeText(before: unknown, after: unknown): string {
  if (!after || typeof after !== "object") return "";
  const b = (before ?? {}) as Record<string, unknown>;
  return Object.entries(after as Record<string, unknown>)
    .filter(([k]) => k !== "updatedAt")
    .slice(0, 4)
    .map(([k, v]) => (k in b ? `${k} ${fmt(b[k])} → ${fmt(v)}` : `${k} ${fmt(v)}`))
    .join(", ");
}
function fmt(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v).slice(0, 60);
  return String(v);
}

/** Decisions, edits and tasks, newest first (brief Activity tab). */
export async function listActivity(limit = 60): Promise<ActivityItem[]> {
  const db = await getDb();
  const [audits, taskRows, people] = await Promise.all([
    db.select().from(auditLog).orderBy(desc(auditLog.at)).limit(limit),
    db.select().from(tasks).orderBy(desc(tasks.updatedAt)).limit(limit),
    db.select({ id: employees.id, name: employees.name }).from(employees),
  ]);
  const names = new Map(people.map(p => [p.id, p.name]));
  const items: ActivityItem[] = [
    ...audits.map(a => ({
      id: `audit-${a.id}`, at: a.at.toISOString(), kind: "audit" as const, actorName: a.actorId ? (names.get(a.actorId) ?? a.actorId) : "System",
      action: a.action, entityType: a.entityType, entityId: a.entityId,
      text: a.action.endsWith(".updated") ? `edited ${a.entityType.replace(/_/g, " ")} ${a.entityId}: ${changeText(a.before, a.after)}` : `${VERB[a.action] ?? a.action} · ${a.entityId}`,
    })),
    ...taskRows.map(t => ({
      id: `task-${t.id}`, at: t.updatedAt.toISOString(), kind: "task" as const, actorName: names.get(t.assigneeId) ?? t.assigneeId,
      action: "task", entityType: "task", entityId: t.id, text: t.title, status: t.status,
    })),
  ];
  return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

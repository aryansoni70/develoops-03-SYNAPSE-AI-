/** In-app inbox (docs/08 "In-app inbox and bell"). */
import "server-only";
import { and, count, desc, eq, getDb, inArray, isNull, notifications, tasks, type Db } from "@sto/db";
import { notFound } from "@/lib/http";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function withTasks(db: Db, rows: (typeof notifications.$inferSelect)[]) {
  const ids = [...new Set(rows.map(r => r.taskId).filter((x): x is string => Boolean(x)))];
  const taskRows = ids.length ? await db.select().from(tasks).where(inArray(tasks.id, ids)) : [];
  const byId = new Map(taskRows.map(t => [t.id, t]));
  return rows.map(r => {
    const t = r.taskId ? byId.get(r.taskId) : undefined;
    return {
      id: r.id, kind: r.kind, title: r.title, body: r.body, taskId: r.taskId, link: r.link,
      readAt: r.readAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString(),
      task: t ? { id: t.id, status: t.status, title: t.title, instructions: t.instructions, dueAt: t.dueAt, blockedReason: t.blockedReason, kind: t.kind, assigneeId: t.assigneeId } : null,
    };
  });
}

export async function listNotifications(employeeId: string, db?: Db) {
  const database = db ?? (await getDb());
  const rows = await database.select().from(notifications).where(eq(notifications.employeeId, employeeId)).orderBy(desc(notifications.createdAt)).limit(100);
  return withTasks(database, rows);
}

export async function unreadSummary(employeeId: string, db?: Db) {
  const database = db ?? (await getDb());
  const unread = and(eq(notifications.employeeId, employeeId), isNull(notifications.readAt));
  const [{ n } = { n: 0 }] = await database.select({ n: count() }).from(notifications).where(unread);
  const [latest] = await database.select().from(notifications).where(unread).orderBy(desc(notifications.createdAt)).limit(1);
  return { count: Number(n), latest: latest ? (await withTasks(database, [latest]))[0]! : null };
}

export async function markRead(employeeId: string, id: string, db?: Db) {
  const database = db ?? (await getDb());
  if (!UUID.test(id)) throw notFound("No such notification.");
  const [row] = await database
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, id), eq(notifications.employeeId, employeeId)))
    .returning({ id: notifications.id });
  if (!row) throw notFound("No such notification.");
  return { id: row.id };
}

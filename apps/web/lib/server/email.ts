/**
 * Outbox sender (docs/08 "Email (demo)"). Rows are written inside the approving transaction as
 * `recorded`; after the response, each is sent with Resend when RESEND_API_KEY is set. Without a
 * key they stay `recorded` and are visible at /outbox. The key is never logged or returned.
 */
import "server-only";
import { Resend } from "resend";
import { and, desc, eq, getDb, inArray, outbox, type Db } from "@sto/db";

const DEFAULT_FROM = "onboarding@resend.dev";

export function emailConfig() {
  return {
    enabled: Boolean(process.env.RESEND_API_KEY),
    from: process.env.EMAIL_FROM || DEFAULT_FROM,
    override: process.env.DEMO_EMAIL_OVERRIDE || null,
  };
}

/** The HTML body: the task message in a simple card with an "Open in app" link. */
export function htmlEmail(text: string, link: string): string {
  const escape = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e5e5e5;border-radius:10px;padding:20px"><pre style="white-space:pre-wrap;font-family:inherit;font-size:14px;line-height:1.5;margin:0">${escape(text)}</pre><p style="margin-top:16px"><a href="${escape(link)}" style="background:#171717;color:#fff;padding:8px 14px;border-radius:8px;text-decoration:none;font-size:14px">Open in app</a></p></div>`;
}

/** Send the given recorded outbox rows. Never throws: failures are stored on the row. */
export async function sendOutbox(ids: string[], db?: Db): Promise<void> {
  if (!ids.length) return;
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  const database = db ?? (await getDb());
  const { from, override } = emailConfig();
  const resend = new Resend(key);
  const rows = await database.select().from(outbox).where(and(inArray(outbox.id, ids), eq(outbox.status, "recorded")));
  for (const row of rows) {
    const to = override ?? row.toEmail;
    const subject = override ? `[to ${row.toName ?? row.toEmail}] ${row.subject}` : row.subject;
    try {
      const { data, error } = await resend.emails.send({ from, to, subject, text: row.bodyText, html: row.bodyHtml ?? undefined });
      if (error) await database.update(outbox).set({ status: "failed", error: String(error.message ?? "Send failed").slice(0, 300) }).where(eq(outbox.id, row.id));
      else await database.update(outbox).set({ status: "sent", providerId: data?.id ?? null, sentAt: new Date(), error: null }).where(eq(outbox.id, row.id));
    } catch (e) {
      const message = e instanceof Error ? e.message : "Send failed";
      await database.update(outbox).set({ status: "failed", error: message.replaceAll(key, "[key]").slice(0, 300) }).where(eq(outbox.id, row.id));
    }
  }
}

export async function listOutbox(db?: Db) {
  const database = db ?? (await getDb());
  const rows = await database.select().from(outbox).orderBy(desc(outbox.createdAt)).limit(200);
  return rows.map(r => ({
    id: r.id, channel: r.channel, toEmail: r.toEmail, toName: r.toName, subject: r.subject, bodyText: r.bodyText,
    status: r.status, error: r.error, taskId: r.taskId, createdAt: r.createdAt.toISOString(), sentAt: r.sentAt?.toISOString() ?? null,
  }));
}

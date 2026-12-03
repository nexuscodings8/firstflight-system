import "server-only";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { deliver, type Sent } from "./mailer";

/** Public address of the site, for links in emails. Render sets RENDER_EXTERNAL_URL automatically. */
export const siteUrl = () => (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000").replace(/\/$/, "");

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Sends one email (SMTP or Resend, see src/lib/mailer.ts); records it as SKIPPED when no provider is set.
 * Never throws: a failed email must not undo the work it reports on. Call it after the database change commits.
 */
export async function sendEmail(to: string, subject: string, body: string, link?: string) {
  return (await sendEmailResult(to, subject, body, link)).status;
}

/** sendEmail, also returning why it failed (kept with activation links so staff can see it and resend). */
export async function sendEmailResult(to: string, subject: string, body: string, link?: string): Promise<Sent> {
  const url = link ? `${siteUrl()}${link}` : undefined;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#0f2350;max-width:560px">
      <p style="font-size:18px;font-weight:bold;color:#04429f">FIRST FLIGHT</p>
      <p>${esc(body).replace(/\n/g, "<br>")}</p>
      ${url ? `<p><a href="${esc(url)}" style="display:inline-block;background:#04429f;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Open in FIRST FLIGHT</a></p>` : ""}
      <p style="font-size:12px;color:#4d5b7c">This is an automatic message from FIRST FLIGHT. Please do not reply to it.</p></div>`;
  const { status, error } = await deliver({ to, subject, html, text: `${body}${url ? `\n\n${url}` : ""}` });
  // The copy kept for staff never contains a usable link: tokens are removed.
  const kept = body.replace(/([?&]token=)[A-Za-z0-9_-]+/g, "$1[removed]").slice(0, 8000);
  try { await db.insert(s.emailLog).values({ toEmail: to, subject, status, error, body: kept }); } catch { /* logging must not break the request */ }
  return { status, error };
}

/** Email a user by id (skips deactivated accounts). */
export async function emailUser(userId: string | null | undefined, subject: string, body: string, link?: string) {
  if (!userId) return;
  const u = await db.query.users.findFirst({ where: eq(s.users.id, userId), columns: { email: true, active: true } });
  if (u?.active) await sendEmail(u.email, subject, body, link);
}

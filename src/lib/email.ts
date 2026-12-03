import "server-only";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { deliver, departmentSender, type Sent } from "./mailer";
import { absolute, getEmailSettings, getSupport, supportLines, type SupportInfo } from "./email-settings";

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
export async function sendEmailResult(to: string, subject: string, body: string, link?: string, opts: { button?: string } = {}): Promise<Sent> {
  const site = siteUrl();
  const url = link ? (/^https?:\/\//.test(link) ? link : `${site}${link}`) : undefined;
  const [cfg, sup] = await Promise.all([getEmailSettings(), getSupport()]);
  const html = emailHtml({ body, url, button: opts.button ?? "Open in FIRST FLIGHT", logo: absolute(site, cfg.logoUrl || "/logo-full.png"), contacts: sup });
  const text = `${body}${url ? `\n\n${url}` : ""}\n\n--\nFIRST FLIGHT LTD (automatic message)\n${supportLines(sup).join("\n")}`;
  const { status, error } = await deliver({ to, subject, html, text });
  // The copy kept for staff never contains a usable link: tokens are removed.
  const kept = body.replace(/([?&]token=)[A-Za-z0-9_-]+/g, "$1[removed]").slice(0, 8000);
  try { await db.insert(s.emailLog).values({ toEmail: to, subject, status, error, body: kept, department: "GENERAL", fromEmail: departmentSender("GENERAL").address, sentAt: status === "SENT" ? new Date() : null }); } catch { /* logging must not break the request */ }
  return { status, error };
}

/** The branded email: logo, message (links clickable), optional button, and the official contacts. Table layout
 * with inline styles, which mail apps on phones and computers display reliably. */
export function emailHtml(x: { body: string; url?: string; button: string; logo: string; contacts: SupportInfo; note?: string }) {
  const linkify = (t: string) => esc(t).replace(/(https?:\/\/[^\s<]+)/g, (u) => `<a href="${u}" style="color:#04429f;word-break:break-all">${u}</a>`);
  const lines = supportLines(x.contacts).map((l) => {
    if (l.startsWith("Phone: ")) return `Phone: ${x.contacts.phones.map((p) => `<a href="tel:${p.replace(/[^\d+]/g, "")}" style="color:#04429f">${esc(p)}</a>`).join(" / ")}`;
    if (l.startsWith("Email: ")) return `Email: <a href="mailto:${esc(x.contacts.email)}" style="color:#04429f">${esc(x.contacts.email)}</a>`;
    if (l.startsWith("WhatsApp: ")) return `WhatsApp: ${x.contacts.whatsapp.map((w) => `<a href="https://wa.me/${w.number}" style="color:#04429f">+${w.number}</a>`).join(" / ")}`;
    return esc(l);
  });
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:#eef3fb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3fb"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#0f2350">
<tr><td style="padding:18px 24px;border-bottom:4px solid #04429f"><img src="${esc(x.logo)}" alt="FIRST FLIGHT LTD" width="120" style="display:block;width:120px;max-width:40%;height:auto;border:0"></td></tr>
<tr><td style="padding:22px 24px;font-size:15px;line-height:1.55">${linkify(x.body).replace(/\n/g, "<br>")}
${x.url ? `<p style="margin:22px 0 4px"><a href="${esc(x.url)}" style="display:inline-block;background:#04429f;color:#ffffff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:bold">${esc(x.button)}</a></p>` : ""}</td></tr>
<tr><td style="padding:16px 24px;background:#f6f8fc;border-top:1px solid #e2e8f3;font-size:13px;line-height:1.6;color:#33415e">
<strong style="color:#04429f">Need help? Contact FIRST FLIGHT LTD</strong><br>${lines.join("<br>")}
<p style="margin:10px 0 0;font-size:12px;color:#5b6884">${esc(x.note ?? "This is an automatic message from FIRST FLIGHT. Replies may not be read: please contact our support team using the details above.")}</p></td></tr>
</table></td></tr></table></body></html>`;
}

/** Email a user by id (skips deactivated accounts). */
export async function emailUser(userId: string | null | undefined, subject: string, body: string, link?: string) {
  if (!userId) return;
  const u = await db.query.users.findFirst({ where: eq(s.users.id, userId), columns: { email: true, active: true } });
  if (u?.active) await sendEmail(u.email, subject, body, link);
}

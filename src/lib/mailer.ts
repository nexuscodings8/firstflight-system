// How emails leave the system. No "server-only": the email test script uses it too.
//
// Three senders, each with its own settings (in the server's .env, never in the code or the database):
//   GENERAL – ordinary automated messages (welcome, invitations, password resets, application updates…). Unchanged:
//     SMTP_HOST, SMTP_PORT (465 = SSL, 587 = STARTTLS), SMTP_USER (the full address), SMTP_PASS, EMAIL_FROM
//     SMTP_TLS_INSECURE=true only when SMTP_HOST is localhost (the certificate names the mail domain).
//     Or Resend (an email API): RESEND_API_KEY, EMAIL_FROM
//   FINANCE – messages Finance sends to clients: FINANCE_SMTP_USER, FINANCE_SMTP_PASS, FINANCE_EMAIL_FROM
//   ADMIN   – official administrative messages:  ADMIN_SMTP_USER, ADMIN_SMTP_PASS, ADMIN_EMAIL_FROM
//     Both use SMTP_HOST / SMTP_PORT / SMTP_TLS_INSECURE unless FINANCE_SMTP_HOST / _PORT (ADMIN_…) are set, and log in
//     as their own mailbox, so the mail server signs them (DKIM) for the domain and SPF/DMARC pass.
//     Replies go to FINANCE_REPLY_TO / ADMIN_REPLY_TO, by default the sending address itself.
//     A department that isn't configured never falls back to another address: its messages are refused, not
//     sent from the wrong mailbox.
// EMAIL_FROM looks like: FIRST FLIGHT <no-reply@firstflightltd.com>
import nodemailer, { type Transporter } from "nodemailer";

export type Department = "GENERAL" | "FINANCE" | "ADMIN";
export const DEPARTMENTS: Department[] = ["GENERAL", "FINANCE", "ADMIN"];
export const DEPARTMENT_LABEL: Record<Department, string> = { GENERAL: "Company (automated)", FINANCE: "Finance Department", ADMIN: "Administration" };
export type Attachment = { filename: string; content: Buffer; contentType: string };
export type Mail = { to: string; subject: string; html: string; text: string; attachments?: Attachment[] };
export type Sent = { status: "SENT" | "FAILED" | "SKIPPED"; error: string | null; messageId?: string | null };

export const emailProvider = (): "SMTP" | "RESEND" | null =>
  process.env.SMTP_HOST && process.env.EMAIL_FROM ? "SMTP" : process.env.RESEND_API_KEY && process.env.EMAIL_FROM ? "RESEND" : null;

type Smtp = { host: string; port: number; user: string; pass: string; insecure: boolean };
type Sender = { from: string; replyTo: string | null; smtp: Smtp | null };

/** The address inside "Name <address>". */
export const addressOf = (from: string) => (from.match(/<([^>]+)>/)?.[1] ?? from).trim().toLowerCase();

function senderFor(d: Department): Sender | null {
  const e = process.env;
  if (d === "GENERAL") {
    const p = emailProvider();
    if (!p) return null;
    return { from: e.EMAIL_FROM ?? "", replyTo: null, smtp: p === "SMTP" ? { host: e.SMTP_HOST!, port: Number(e.SMTP_PORT || 465), user: e.SMTP_USER ?? "", pass: e.SMTP_PASS ?? "", insecure: e.SMTP_TLS_INSECURE === "true" } : null };
  }
  const user = e[`${d}_SMTP_USER`], pass = e[`${d}_SMTP_PASS`], from = e[`${d}_EMAIL_FROM`], host = e[`${d}_SMTP_HOST`] || e.SMTP_HOST;
  if (!user || !pass || !from || !host) return null;
  const insecure = (e[`${d}_SMTP_TLS_INSECURE`] ?? e.SMTP_TLS_INSECURE) === "true";
  return { from, replyTo: e[`${d}_REPLY_TO`] || addressOf(from), smtp: { host, port: Number(e[`${d}_SMTP_PORT`] || e.SMTP_PORT || 465), user, pass, insecure } };
}

/** What a department sends from, for display and records (never the password). */
export function departmentSender(d: Department) {
  const s = senderFor(d);
  const missing = d === "GENERAL" ? [] : [`${d}_SMTP_USER`, `${d}_SMTP_PASS`, `${d}_EMAIL_FROM`].filter((k) => !process.env[k]);
  return { ready: !!s, from: s?.from ?? null, address: s ? addressOf(s.from) : null, replyTo: s?.replyTo ?? null, missing,
    // The mail server only signs and accepts mail sent from the mailbox that logged in.
    mismatch: !!s?.smtp?.user && d !== "GENERAL" && addressOf(s.from) !== s.smtp.user.toLowerCase() };
}

const pools = new Map<string, Transporter>();
function transporter(c: Smtp) {
  const k = `${c.host}|${c.port}|${c.user}`;
  let t = pools.get(k);
  if (!t) {
    t = nodemailer.createTransport({
      host: c.host, port: c.port, secure: c.port === 465,
      auth: c.user ? { user: c.user, pass: c.pass } : undefined,
      tls: c.insecure ? { rejectUnauthorized: false } : undefined,
      connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
      pool: true, maxConnections: 2,
    });
    pools.set(k, t);
  }
  return t;
}

/**
 * Sends one email from a department's sender; SKIPPED when that sender is not configured. Never throws.
 * SENT means the mail server accepted the message (it then delivers it; a bounce comes back to the sending mailbox).
 */
export async function deliver(m: Mail, department: Department = "GENERAL"): Promise<Sent> {
  const s = senderFor(department);
  if (!s) return { status: "SKIPPED", error: department === "GENERAL" ? null : `The ${DEPARTMENT_LABEL[department]} email account is not set up on the server.` };
  try {
    if (s.smtp) {
      const info = await transporter(s.smtp).sendMail({ from: s.from, to: m.to, subject: m.subject, html: m.html, text: m.text, ...(s.replyTo ? { replyTo: s.replyTo } : {}), attachments: m.attachments });
      // Only what the server accepted counts as sent; rejected recipients are a failure.
      if (info.rejected?.length) return { status: "FAILED", error: `The mail server refused ${info.rejected.join(", ")}: ${info.response}`.slice(0, 300), messageId: info.messageId ?? null };
      return { status: "SENT", error: null, messageId: info.messageId ?? null };
    }
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: s.from, to: [m.to], subject: m.subject, html: m.html, text: m.text, ...(s.replyTo ? { reply_to: s.replyTo } : {}),
        ...(m.attachments?.length ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.content.toString("base64") })) } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { status: "FAILED", error: `${r.status} ${(await r.text()).slice(0, 300)}` };
    return { status: "SENT", error: null, messageId: ((await r.json().catch(() => ({}))) as { id?: string }).id ?? null };
  } catch (e) {
    return { status: "FAILED", error: (e as Error).message.slice(0, 300) };
  }
}

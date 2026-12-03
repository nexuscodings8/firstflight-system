// How emails leave the system. No "server-only": the email test script uses it too.
//   SMTP (a mailbox on your own domain, e.g. no-reply@firstflightltd.com on the hosting's mail server):
//     SMTP_HOST, SMTP_PORT (465 = SSL, 587 = STARTTLS), SMTP_USER (the full address), SMTP_PASS, EMAIL_FROM
//     SMTP_TLS_INSECURE=true only when SMTP_HOST is localhost (the certificate names the mail domain).
//   Resend (an email API): RESEND_API_KEY, EMAIL_FROM
// EMAIL_FROM looks like: FIRST FLIGHT <no-reply@firstflightltd.com>
import nodemailer, { type Transporter } from "nodemailer";

export type Mail = { to: string; subject: string; html: string; text: string };
export type Sent = { status: "SENT" | "FAILED" | "SKIPPED"; error: string | null };

export const emailProvider = (): "SMTP" | "RESEND" | null =>
  process.env.SMTP_HOST && process.env.EMAIL_FROM ? "SMTP" : process.env.RESEND_API_KEY && process.env.EMAIL_FROM ? "RESEND" : null;

let smtp: Transporter | undefined;
function transporter() {
  if (smtp) return smtp;
  const port = Number(process.env.SMTP_PORT || 465);
  smtp = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? "" } : undefined,
    tls: process.env.SMTP_TLS_INSECURE === "true" ? { rejectUnauthorized: false } : undefined,
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
    pool: true, maxConnections: 2,
  });
  return smtp;
}

/** Sends one email with the configured provider; SKIPPED when none is configured. Never throws. */
export async function deliver(m: Mail): Promise<Sent> {
  const from = process.env.EMAIL_FROM ?? "";
  try {
    switch (emailProvider()) {
      case "SMTP":
        await transporter().sendMail({ from, to: m.to, subject: m.subject, html: m.html, text: m.text });
        return { status: "SENT", error: null };
      case "RESEND": {
        const r = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ from, to: [m.to], subject: m.subject, html: m.html, text: m.text }),
          signal: AbortSignal.timeout(8000),
        });
        return r.ok ? { status: "SENT", error: null } : { status: "FAILED", error: `${r.status} ${(await r.text()).slice(0, 300)}` };
      }
      default:
        return { status: "SKIPPED", error: null };
    }
  } catch (e) {
    return { status: "FAILED", error: (e as Error).message.slice(0, 300) };
  }
}

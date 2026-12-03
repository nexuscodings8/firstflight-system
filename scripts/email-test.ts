// Sends one test email with the configured provider, to check the email settings.
// Usage (on the server): npm run email:test -- you@example.com
import { deliver, emailProvider } from "../src/lib/mailer";

async function main() {
  const to = process.argv[2];
  if (!to || !to.includes("@")) throw new Error("Give the address to send the test to: npm run email:test -- you@example.com");
  const provider = emailProvider();
  if (!provider) throw new Error("No email provider is set: add SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and EMAIL_FROM to .env.");
  console.log(`Sending a test email to ${to} with ${provider} (${provider === "SMTP" ? `${process.env.SMTP_HOST}:${process.env.SMTP_PORT || 465}` : "Resend"}) from ${process.env.EMAIL_FROM}…`);
  const r = await deliver({
    to, subject: "FIRST FLIGHT: test email",
    text: "This is a test email from the FIRST FLIGHT system. If you can read it, email notifications work.",
    html: '<div style="font-family:Arial,sans-serif;color:#0f2350"><p style="font-size:18px;font-weight:bold;color:#04429f">FIRST FLIGHT</p><p>This is a test email from the FIRST FLIGHT system. If you can read it, email notifications work.</p></div>',
  });
  console.log(r.status === "SENT" ? "SENT. Check the inbox (and the spam folder)." : `FAILED: ${r.error}`);
  process.exit(r.status === "SENT" ? 0 : 1);
}
main().catch((e) => { console.error(e.message); process.exit(1); });

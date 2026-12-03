import "server-only";
// The welcome email for clients who create their own account on the website. Sent in the background after the
// account exists and the client is signed in: the client never has to open it to continue.
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { logActivity } from "./activity";
import { sendEmailResult, siteUrl } from "./email";
import { absolute, getEmailSettings, render } from "./email-settings";

/** `next`: where the client was going when they registered (e.g. an application they started); else the setting. */
export async function sendClientWelcome(userId: string, next?: string | null) {
  try {
    const u = await db.query.users.findFirst({ where: eq(s.users.id, userId), columns: { id: true, name: true, email: true, role: true } });
    if (!u || u.role !== "CLIENT") return;
    const cfg = await getEmailSettings();
    const site = siteUrl();
    const continueUrl = absolute(site, next || cfg.clientContinueUrl);
    const vars = { name: u.name, email: u.email, continue_url: continueUrl, client_login_url: absolute(site, cfg.clientLoginUrl) };
    const r = await sendEmailResult(u.email, render(cfg.clientWelcomeSubject, vars), render(cfg.clientWelcomeBody, vars), continueUrl, { button: "Continue your application" });
    await logActivity(db, { actorId: u.id, action: r.status === "SENT" ? "client.welcome_sent" : "client.welcome_email_failed", entityType: "user", entityId: u.id,
      summary: `Welcome email to ${u.name} (${u.email}): ${r.status === "SENT" ? "sent" : r.status === "SKIPPED" ? "not sent, email isn't configured" : `failed: ${r.error}`}` });
  } catch (e) {
    console.error("client welcome email:", (e as Error).message); // never affects the client's registration
  }
}

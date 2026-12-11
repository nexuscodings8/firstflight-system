import "server-only";
// Portal access for clients registered by staff (existing clients entered manually, historical clients): the
// welcome email with a secure single-use activation link, its delivery recorded so staff can follow up and resend,
// and the "new application" email for clients whose account is already active (no second activation).
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { logActivity } from "./activity";
import { sendEmailResult, siteUrl } from "./email";
import { ACTIVATION_DAYS, createActivationToken } from "./tokens";
import { COMPANY } from "./company";
import { STAGE_LABEL, label } from "./format";
import { VISA_STAGE_LABEL, type VisaStage } from "./visa-flow";
import { portalStatus, type PortalStatus, type TokenInfo } from "./activation-status";

type Actor = { id: string; name: string };

/** What the client is registered for, in plain words, for the email. */
async function applicationLines(clientId: string, appId?: string | null) {
  const apps = await db.query.applications.findMany({
    where: appId ? eq(s.applications.id, appId) : and(eq(s.applications.clientId, clientId), inArray(s.applications.status, ["ACTIVE", "ON_HOLD", "COMPLETED"])),
    orderBy: [desc(s.applications.createdAt)], limit: 3,
    with: { consultant: { columns: { name: true } }, checklist: { columns: { mandatory: true, state: true } } },
  });
  return apps.map((a) => {
    const stage = a.status === "ACTIVE" ? (a.visaStage ? VISA_STAGE_LABEL[a.visaStage as VisaStage] : STAGE_LABEL[a.stage]) : label(a.status);
    const missing = a.checklist.filter((c) => c.mandatory && ["PENDING", "REQUESTED", "REJECTED"].includes(c.state)).length;
    return `• ${(a.selection as { title?: string }).title ?? "Your application"} (reference ${a.reference})\n  Current stage: ${stage}${a.consultant ? `\n  Your consultant: ${a.consultant.name}` : "\n  Your consultant: assigned shortly (you will be notified)"}${missing ? `\n  Next step: upload ${missing} required document${missing === 1 ? "" : "s"} in the portal` : ""}`;
  });
}

/**
 * Creates a fresh activation link (any earlier one stops working), emails it, and records whether the email went
 * out. Refuses for an account that's already active. Returns the link for staff to share in person if needed.
 */
export async function sendActivation(clientId: string, by: Actor | null, opts: { appId?: string | null; reason: "registered" | "resend" | "self" }) {
  const u = await db.query.users.findFirst({ where: and(eq(s.users.id, clientId), eq(s.users.role, "CLIENT")) });
  if (!u) return { error: "Client not found." } as const;
  if (u.activatedAt) return { error: `${u.name}'s portal account is already active. They sign in with their own password (or use "Forgot your password?").` } as const;
  const { token, id } = await createActivationToken(u.id, by?.id ?? u.id);
  const link = `${siteUrl()}/activate?token=${token}`;
  const lines = await applicationLines(u.id, opts.appId);
  const body = `Hello ${u.name},

Welcome to FIRST FLIGHT. ${opts.reason === "self" ? "Here is your new activation link." : `${by?.name ?? "Our team"} has registered you in our client system`}${lines.length && opts.reason !== "self" ? `, with the following ${lines.length === 1 ? "service" : "services"}:` : "."}
${lines.length ? `\n${lines.join("\n")}\n` : ""}
You can now use the FIRST FLIGHT Client Portal to follow your application's progress, see your documents, invoices, payments and appointments, and know your next steps. You don't need to apply again or create another account: everything already registered for you is waiting there.

To activate your account, open this secure link and create your own password (it works once and expires in ${ACTIVATION_DAYS} days):
${link}

Your sign-in email is ${u.email}. We will never send you a password by email. If the link has expired, open it anyway and ask for a new one, or contact us at ${COMPANY.email} or ${COMPANY.phones.join(" / ")}.

${COMPANY.legalName}`;
  const r = await sendEmailResult(u.email, `Welcome to FIRST FLIGHT: activate your client portal`, body);
  await db.update(s.accountTokens).set({ emailStatus: r.status, emailError: r.error, emailTo: u.email, emailedAt: new Date() }).where(eq(s.accountTokens.id, id));
  await logActivity(db, { actorId: by?.id ?? u.id, action: r.status === "SENT" ? "client.activation_sent" : "client.activation_email_failed", entityType: "user", entityId: u.id,
    summary: `${opts.reason === "self" ? `${u.name} asked for a new activation link` : `${by?.name} ${opts.reason === "resend" ? "resent" : "sent"} the portal activation email to ${u.name}`} (${u.email}): ${r.status === "SENT" ? "sent" : r.status === "SKIPPED" ? "not sent, email isn't configured" : `failed: ${r.error}`}` });
  return { link, status: r.status, error: r.error };
}

/** A client whose account is already active gets told a new application was registered for them (no activation). */
export async function sendNewApplicationEmail(clientId: string, appId: string, by: Actor) {
  const u = await db.query.users.findFirst({ where: eq(s.users.id, clientId) });
  if (!u?.active) return null;
  const lines = await applicationLines(u.id, appId);
  const r = await sendEmailResult(u.email, `A new application was registered for you at FIRST FLIGHT`, `Hello ${u.name},

${by.name} has registered a new service for you:

${lines.join("\n")}

Sign in to your FIRST FLIGHT Client Portal with your usual email and password to follow it and see your next steps.

${COMPANY.legalName}`, `/portal/applications/${appId}`);
  await logActivity(db, { actorId: by.id, action: "client.application_email", entityType: "user", entityId: u.id, applicationId: appId, summary: `${by.name} registered a new application for ${u.name}, who already has an active account: notification email ${r.status === "SENT" ? "sent" : r.status === "SKIPPED" ? "not sent (email isn't configured)" : `failed: ${r.error}`}` });
  return r.status;
}

/** Portal access status of clients, with their latest activation link. */
export async function accessOf(clientIds: string[]) {
  if (!clientIds.length) return new Map<string, { status: PortalStatus; latest: TokenInfo }>();
  const [users, tokens] = await Promise.all([
    db.select({ id: s.users.id, activatedAt: s.users.activatedAt }).from(s.users).where(inArray(s.users.id, clientIds)),
    db.select().from(s.accountTokens).where(and(inArray(s.accountTokens.userId, clientIds), eq(s.accountTokens.purpose, "ACTIVATE"))).orderBy(desc(s.accountTokens.createdAt)),
  ]);
  const latest = new Map<string, TokenInfo>();
  for (const t of tokens) if (!latest.has(t.userId)) latest.set(t.userId, t);
  return new Map(users.map((u) => { const l = latest.get(u.id) ?? null; return [u.id, { status: portalStatus(u.activatedAt, l), latest: l }]; }));
}

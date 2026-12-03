"use server";
import { revalidatePath } from "next/cache";
import { CUTOFF_LABEL, type Cutoff } from "@/lib/refund-calc";
import { and, desc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { SERVICES, getOffice, getRefundPolicy, saveSetting } from "@/lib/settings";
import { SERVICE_LABEL } from "@/lib/format";
import { sendEmailResult, siteUrl } from "@/lib/email";
import { CLIENT_PLACEHOLDERS, DEFAULT_EMAIL, STAFF_PLACEHOLDERS, absolute, getEmailSettings, getSupportSettings, render } from "@/lib/email-settings";

export type SetState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 500) => String(fd.get(k) ?? "").trim().slice(0, n);

export async function saveOffice(_: SetState, fd: FormData): Promise<SetState> {
  const me = await requireUser(["ADMIN"]);
  const v = { address: str(fd, "address", 300), mapsUrl: str(fd, "mapsUrl", 500), phone: str(fd, "phone", 40), hours: str(fd, "hours", 120), confirmed: true };
  if (v.address.length < 8) return { error: "Enter the full office address." };
  if (!/^https:\/\/(www\.)?(google\.[a-z.]+\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.[a-z.]+)/i.test(v.mapsUrl)) return { error: "Paste a Google Maps link (from Share → Copy link in Google Maps)." };
  const before = await getOffice();
  await saveSetting("office", v, me.id);
  await logActivity(db, { actorId: me.id, action: "settings.office", entityType: "settings", entityId: "office", summary: `${me.name} updated the office details`, changes: { office: [before, v] } });
  revalidatePath("/", "layout"); // the footer shows the office location everywhere
  revalidatePath("/staff/settings");
  return { ok: "Office details saved. New appointment invitations use them." };
}

export async function saveRefundPolicy(_: SetState, fd: FormData): Promise<SetState> {
  const me = await requireUser(["ADMIN", "FINANCE"]);
  const service = str(fd, "service", 10);
  if (!(SERVICES as readonly string[]).includes(service)) return { error: "Unknown service." };
  const after = Number(str(fd, "eligibleAfterDays", 5)), win = Number(str(fd, "windowDays", 5));
  if (!Number.isInteger(after) || after < 0 || after > 730) return { error: "Days before refunds open must be a whole number from 0 to 730." };
  if (!Number.isInteger(win) || win < 0 || win > 1825) return { error: "Days refunds stay open must be a whole number from 0 (no end) to 1825." };
  const ra = Number(str(fd, "refundAfterCompletionDays", 5)), pa = Number(str(fd, "reapplyAfterCompletionDays", 5));
  if (![ra, pa].every((x) => Number.isInteger(x) && x >= 0 && x <= 730)) return { error: "Waiting periods after completion must be whole numbers of days from 0 to 730." };
  const cutoff = str(fd, "refundCutoff", 20) as Cutoff;
  if (!(cutoff in CUTOFF_LABEL)) return { error: "Choose the refund cutoff for this service." };
  const v = { refundCutoff: cutoff, eligibleAfterDays: after, windowDays: win, allowReapplication: fd.get("allowReapplication") === "on", terms: str(fd, "terms", 1500) || "Refunds follow the terms of your signed service contract.", refundAfterCompletionDays: ra, reapplyAfterCompletionDays: pa };
  const before = await getRefundPolicy(service);
  await saveSetting(`refund_policy:${service}`, v, me.id);
  await logActivity(db, { actorId: me.id, action: "settings.refund_policy", entityType: "settings", entityId: `refund_policy:${service}`, summary: `${me.name} changed the ${SERVICE_LABEL[service]} refund policy (opens after ${after} days, open for ${win || "unlimited"} days; after completion: refund after ${ra} days, reapplication after ${pa} days; cutoff: ${CUTOFF_LABEL[cutoff].toLowerCase()})`, changes: { policy: [before, v] } });
  revalidatePath("/staff/settings");
  return { ok: `${SERVICE_LABEL[service]} refund policy saved.` };
}

/** Saving a contract creates a new version; contracts already signed keep the exact text the client saw. */
export async function saveContractTemplate(_: SetState, fd: FormData): Promise<SetState> {
  const me = await requireUser(["ADMIN"]);
  const service = str(fd, "service", 10);
  if (!(SERVICES as readonly string[]).includes(service)) return { error: "Unknown service." };
  const title = str(fd, "title", 150), body = String(fd.get("body") ?? "").trim().slice(0, 40000);
  if (title.length < 3 || body.length < 100) return { error: "Enter a title and the full contract text." };
  const [last] = await db.select().from(s.contractTemplates).where(eq(s.contractTemplates.service, service)).orderBy(desc(s.contractTemplates.version)).limit(1);
  if (last && last.title === title && last.body === body) return { ok: "No changes to save." };
  const version = (last?.version ?? 0) + 1;
  await db.transaction(async (tx) => {
    await tx.update(s.contractTemplates).set({ active: false }).where(and(eq(s.contractTemplates.service, service), eq(s.contractTemplates.active, true)));
    await tx.insert(s.contractTemplates).values({ service, version, title, body, createdById: me.id });
    await logActivity(tx, { actorId: me.id, action: "settings.contract", entityType: "contract_template", entityId: `${service}:${version}`, summary: `${me.name} published version ${version} of the ${SERVICE_LABEL[service]} contract` });
  });
  revalidatePath("/staff/settings");
  return { ok: `Version ${version} saved. New contracts use it; signed ones keep their version.` };
}

// ---------- Email & support (administrators) ----------
const URLISH = /^(\/[^\s]*|https:\/\/[^\s]+)$/i;

export async function saveSupportSettings(_: SetState, fd: FormData): Promise<SetState> {
  const me = await requireUser(["ADMIN"]);
  const v = { email: str(fd, "email", 200).toLowerCase(), phone: str(fd, "phone", 40), whatsapp: str(fd, "whatsapp", 30).replace(/[^\d]/g, ""), hours: str(fd, "hours", 160) };
  if (!/^\S+@\S+\.\S+$/.test(v.email)) return { error: "Enter the official support email address." };
  if (v.phone && !/^\+?[\d\s()-]{7,}$/.test(v.phone)) return { error: "Enter the support phone number with its country code, e.g. +250 792 881 863." };
  if (v.whatsapp && (v.whatsapp.length < 9 || v.whatsapp.length > 15)) return { error: "Enter the WhatsApp number with its country code, digits only, e.g. 250792881863." };
  const before = await getSupportSettings();
  await saveSetting("support", v, me.id);
  await logActivity(db, { actorId: me.id, action: "settings.support", entityType: "settings", entityId: "support", summary: `${me.name} updated the support contacts`, changes: { support: [before, v] } });
  revalidatePath("/portal", "layout");
  revalidatePath("/staff/settings");
  return { ok: "Support contacts saved. Clients see them in the portal and in every email." };
}

export async function saveEmailSettings(_: SetState, fd: FormData): Promise<SetState> {
  const me = await requireUser(["ADMIN"]);
  const days = Number(str(fd, "staffInviteDays", 3));
  const v = {
    logoUrl: str(fd, "logoUrl", 500), clientContinueUrl: str(fd, "clientContinueUrl", 300), clientLoginUrl: str(fd, "clientLoginUrl", 300), staffLoginUrl: str(fd, "staffLoginUrl", 300),
    staffInviteDays: days,
    staffWelcomeSubject: str(fd, "staffWelcomeSubject", 200), staffWelcomeBody: str(fd, "staffWelcomeBody", 6000),
    clientWelcomeSubject: str(fd, "clientWelcomeSubject", 200), clientWelcomeBody: str(fd, "clientWelcomeBody", 6000),
  };
  if (v.logoUrl && !URLISH.test(v.logoUrl)) return { error: "The logo must be a path on this site (like /logo-full.png) or an https:// address." };
  for (const [k, n] of [["clientContinueUrl", "application continuation link"], ["clientLoginUrl", "client login link"], ["staffLoginUrl", "staff login link"]] as const) if (!URLISH.test(v[k])) return { error: `The ${n} must be a path on this site (starting with /) or an https:// address.` };
  if (!Number.isInteger(days) || days < 1 || days > 30) return { error: "Invitation links can be valid for 1 to 30 days." };
  if (!v.staffWelcomeSubject || !v.clientWelcomeSubject) return { error: "Both welcome emails need a subject." };
  if (!v.staffWelcomeBody.includes("{{activation_link}}")) return { error: "The staff welcome email must contain {{activation_link}}: it's how they create their password." };
  if (!v.clientWelcomeBody.includes("{{continue_url}}") || !v.clientWelcomeBody.includes("{{client_login_url}}")) return { error: "The client welcome email must contain {{continue_url}} and {{client_login_url}}." };
  const unknown = [...`${v.staffWelcomeSubject} ${v.staffWelcomeBody}`.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !(STAFF_PLACEHOLDERS as readonly string[]).includes(k))
    .concat([...`${v.clientWelcomeSubject} ${v.clientWelcomeBody}`.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]).filter((k) => !(CLIENT_PLACEHOLDERS as readonly string[]).includes(k)));
  if (unknown.length) return { error: `Unknown placeholder: {{${unknown[0]}}}. Use only the ones listed under each email.` };
  const before = await getEmailSettings();
  await saveSetting("email", v, me.id);
  const changed = Object.keys(v).filter((k) => JSON.stringify(v[k as keyof typeof v]) !== JSON.stringify(before[k as keyof typeof before]));
  await logActivity(db, { actorId: me.id, action: "settings.email", entityType: "settings", entityId: "email", summary: `${me.name} updated the email settings${changed.length ? ` (${changed.join(", ")})` : ""}` });
  revalidatePath("/staff/settings");
  return { ok: "Email settings saved. New emails use them." };
}

export async function restoreEmailTemplates(_: SetState, fd: FormData): Promise<SetState> {
  const me = await requireUser(["ADMIN"]);
  const which = str(fd, "which", 10);
  if (which !== "staff" && which !== "client") return { error: "Unknown template." };
  const cur = await getEmailSettings();
  const v = which === "staff" ? { ...cur, staffWelcomeSubject: DEFAULT_EMAIL.staffWelcomeSubject, staffWelcomeBody: DEFAULT_EMAIL.staffWelcomeBody } : { ...cur, clientWelcomeSubject: DEFAULT_EMAIL.clientWelcomeSubject, clientWelcomeBody: DEFAULT_EMAIL.clientWelcomeBody };
  await saveSetting("email", v, me.id);
  await logActivity(db, { actorId: me.id, action: "settings.email", entityType: "settings", entityId: "email", summary: `${me.name} restored the default ${which} welcome email` });
  revalidatePath("/staff/settings");
  return { ok: `Default ${which} welcome email restored.` };
}

/** Sends both welcome emails, filled with sample details, to the administrator's own address (nothing is created). */
export async function sendTestWelcomes(_: SetState, _fd?: FormData): Promise<SetState> {
  const me = await requireUser(["ADMIN"]);
  const cfg = await getEmailSettings();
  const site = siteUrl();
  const staffVars = { name: me.name, email: me.email, employee_number: "FF-EMP-0000", role: "Consultant", activation_link: `${site}/activate?token=SAMPLE-LINK-FOR-TESTING`, expiry_days: cfg.staffInviteDays, staff_login_url: absolute(site, cfg.staffLoginUrl) };
  const clientVars = { name: me.name, email: me.email, continue_url: absolute(site, cfg.clientContinueUrl), client_login_url: absolute(site, cfg.clientLoginUrl) };
  const a = await sendEmailResult(me.email, `[TEST] ${render(cfg.staffWelcomeSubject, staffVars)}`, render(cfg.staffWelcomeBody, staffVars), staffVars.activation_link, { button: "Create my password" });
  const b = await sendEmailResult(me.email, `[TEST] ${render(cfg.clientWelcomeSubject, clientVars)}`, render(cfg.clientWelcomeBody, clientVars), clientVars.continue_url, { button: "Continue your application" });
  if (a.status === "SENT" && b.status === "SENT") return { ok: `Both test emails were sent to ${me.email}.` };
  return { error: `Test emails not delivered: ${a.status === "SKIPPED" ? "email isn't configured on the server" : a.error ?? b.error ?? "unknown error"}.` };
}

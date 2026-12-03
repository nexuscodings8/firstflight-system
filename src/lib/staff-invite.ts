import "server-only";
// Staff invitations: when an administrator creates a staff account, the staff member gets a welcome email with
// their employee number, role and a secure single-use link to create their own password. No temporary password is
// generated, shown or emailed. The delivery of each invitation is recorded so administrators can see it and resend.
import { and, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { logActivity } from "./activity";
import { sendEmailResult, siteUrl } from "./email";
import { absolute, getEmailSettings, render } from "./email-settings";
import { label } from "./format";
import { createActivationToken } from "./tokens";

type Actor = { id: string; name: string };

export async function sendStaffInvite(userId: string, by: Actor | null, reason: "created" | "resend" | "self") {
  const u = await db.query.users.findFirst({ where: and(eq(s.users.id, userId)) });
  if (!u || u.role === "CLIENT") return { error: "Staff member not found." } as const;
  if (u.activatedAt || !u.mustChangePassword) return { error: `${u.name} has already created a password. Use "Send password reset link" instead.` } as const;
  const cfg = await getEmailSettings();
  const days = Math.min(30, Math.max(1, Math.round(cfg.staffInviteDays) || 3));
  const { token, id } = await createActivationToken(u.id, by?.id ?? u.id, days);
  const site = siteUrl();
  const link = `${site}/activate?token=${token}`;
  const vars = { name: u.name, email: u.email, employee_number: u.employeeNumber ?? "", role: label(u.role), activation_link: link, expiry_days: days, staff_login_url: absolute(site, cfg.staffLoginUrl) };
  const r = await sendEmailResult(u.email, render(cfg.staffWelcomeSubject, vars), render(cfg.staffWelcomeBody, vars), link, { button: "Create my password" });
  await db.update(s.accountTokens).set({ emailStatus: r.status, emailError: r.error, emailTo: u.email, emailedAt: new Date() }).where(eq(s.accountTokens.id, id));
  await logActivity(db, { actorId: by?.id ?? u.id, action: r.status === "SENT" ? "staff.invite_sent" : "staff.invite_email_failed", entityType: "user", entityId: u.id,
    summary: `${reason === "self" ? `${u.name} asked for a new invitation link` : `${by?.name} ${reason === "resend" ? "resent" : "sent"} the staff invitation to ${u.name}`} (${u.email}): ${r.status === "SENT" ? "sent" : r.status === "SKIPPED" ? "not sent, email isn't configured" : `failed: ${r.error}`}` });
  return { link, status: r.status, error: r.error, days };
}

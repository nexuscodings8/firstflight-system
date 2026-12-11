"use server";
// Administrator user management. New staff get an emailed single-use link to create their own password; a password
// reset sends a reset link. No password is ever generated for, shown to or emailed by an administrator.
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { sendEmailResult, siteUrl } from "@/lib/email";
import { sendStaffInvite } from "@/lib/staff-invite";
import { createResetToken } from "@/lib/tokens";
import { deleteUser } from "@/lib/deletion";
import { label } from "@/lib/format";
import type { Role } from "@/lib/permissions";

// link: shown to the administrator only when the email could not be delivered, so they can pass it on in person.
export type UserState = { ok?: string; error?: string; link?: string; forEmail?: string } | undefined;
const STAFF: Role[] = ["CONSULTANT", "FINANCE", "CONTENT_MANAGER", "ADMIN"];
const ALL: Role[] = [...STAFF, "CLIENT"];

/** A password nobody knows (the account can't be signed in to until its owner creates a password via the link). */
const unusablePassword = () => bcrypt.hash(randomBytes(32).toString("base64url"), 10);
const delivery = (r: { status: string; error: string | null }) => (r.status === "SENT" ? "emailed" : r.status === "SKIPPED" ? "NOT emailed (email isn't configured)" : `NOT emailed (${r.error ?? "delivery failed"})`);

const NewStaff = z.object({
  name: z.string().trim().min(2, "Enter the person's full name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(["CONSULTANT", "FINANCE", "CONTENT_MANAGER", "ADMIN"], { message: "Choose a role" }),
});

export async function createStaff(_: UserState, fd: FormData): Promise<UserState> {
  const admin = await requireUser(["ADMIN"]);
  const p = NewStaff.safeParse({ name: fd.get("name"), email: fd.get("email"), phone: String(fd.get("phone") ?? "") || undefined, role: fd.get("role") });
  if (!p.success) return { error: p.error.issues[0].message };
  if (await db.query.users.findFirst({ where: eq(s.users.email, p.data.email), columns: { id: true } })) return { error: "An account with this email already exists. Change its role or reset its password below instead." };
  // The database gives every staff account its unique employee number (see migration 0001_rules).
  const created = await db.transaction(async (tx) => {
    const [u] = await tx.insert(s.users).values({ name: p.data.name, email: p.data.email, phone: p.data.phone ?? null, role: p.data.role, passwordHash: await unusablePassword(), mustChangePassword: true }).returning({ id: s.users.id, employeeNumber: s.users.employeeNumber });
    await logActivity(tx, { actorId: admin.id, action: "user.created", entityType: "user", entityId: u.id, summary: `${admin.name} created a ${label(p.data.role)} account for ${p.data.name} (${p.data.email}), employee number ${u.employeeNumber}` });
    return u;
  });
  // After the account exists: an email problem never undoes it (the invitation can be resent).
  const r = await sendStaffInvite(created.id, admin, "created");
  revalidatePath("/staff/users");
  if (r.status === undefined) return { ok: `Account created for ${p.data.name}. Employee number: ${created.employeeNumber}.`, error: r.error };
  return { ok: `Account created for ${p.data.name}. Employee number: ${created.employeeNumber}. Invitation ${delivery(r)}${r.status === "SENT" ? ` to ${p.data.email}: it contains a secure link to create a password (valid ${r.days} days).` : "."}`, ...(r.status !== "SENT" ? { link: r.link, forEmail: p.data.email } : {}) };
}

/** Sends a new invitation to a staff member who hasn't created their password yet (the earlier link stops working). */
export async function resendInvite(_: UserState, fd: FormData): Promise<UserState> {
  const admin = await requireUser(["ADMIN"]);
  const t = await target(admin, fd);
  if ("error" in t) return { error: t.error };
  const r = await sendStaffInvite(t.u.id, admin, "resend");
  revalidatePath("/staff/users");
  if (r.status === undefined) return { error: r.error };
  return { ok: `New invitation ${delivery(r)}${r.status === "SENT" ? ` to ${t.u.email}. The earlier link no longer works.` : "."}`, ...(r.status !== "SENT" ? { link: r.link, forEmail: t.u.email } : {}) };
}

async function target(admin: { id: string }, fd: FormData) {
  const id = String(fd.get("userId") ?? "");
  if (id === admin.id) return { error: "You can't change your own account here. Ask another administrator." } as const;
  const u = await db.query.users.findFirst({ where: eq(s.users.id, id) });
  return u ? ({ u } as const) : ({ error: "User not found." } as const);
}

/** An admin must always remain: refuses to remove the last active administrator. */
async function wouldRemoveLastAdmin(userId: string) {
  const others = await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.role, "ADMIN"), eq(s.users.active, true), ne(s.users.id, userId))).limit(1);
  return others.length === 0;
}

/** Emails a password reset link (valid 24 hours). The current password keeps working until the person uses it. */
export async function resetPassword(_: UserState, fd: FormData): Promise<UserState> {
  const admin = await requireUser(["ADMIN"]);
  const t = await target(admin, fd);
  if ("error" in t) return { error: t.error };
  if (t.u.role !== "CLIENT" && !t.u.activatedAt && t.u.mustChangePassword) return resendInvite(_, fd);
  const token = await createResetToken(t.u.id, 24, admin.id);
  const link = `${siteUrl()}/reset-password?token=${token}`;
  const r = await sendEmailResult(t.u.email, "Reset your FIRST FLIGHT password", `Hello ${t.u.name},\n\nAn administrator sent you a link to choose a new password for your FIRST FLIGHT ${t.u.role === "CLIENT" ? "client" : "staff"} account. Open it within 24 hours:\n${link}\n\nYour current password keeps working until you choose a new one. If you didn't expect this, contact us.`, link, { button: "Choose a new password" });
  await logActivity(db, { actorId: admin.id, action: "user.password_reset", entityType: "user", entityId: t.u.id, summary: `${admin.name} sent a password reset link to ${t.u.name}: ${r.status === "SENT" ? "emailed" : r.status === "SKIPPED" ? "not emailed (email isn't configured)" : `email failed: ${r.error}`}` });
  revalidatePath("/staff/users");
  return { ok: `Password reset link ${delivery(r)}${r.status === "SENT" ? ` to ${t.u.email} (valid 24 hours).` : "."}`, ...(r.status !== "SENT" ? { link, forEmail: t.u.email } : {}) };
}

export async function setActive(_: UserState, fd: FormData): Promise<UserState> {
  const admin = await requireUser(["ADMIN"]);
  const t = await target(admin, fd);
  if ("error" in t) return { error: t.error };
  const active = fd.get("active") === "true";
  if (!active && t.u.role === "ADMIN" && (await wouldRemoveLastAdmin(t.u.id))) return { error: "This is the only active administrator, so it can't be deactivated." };
  const open = !active && t.u.role === "CONSULTANT" ? await db.query.applications.findFirst({ where: and(eq(s.applications.consultantId, t.u.id), inArray(s.applications.status, ["ACTIVE", "ON_HOLD"])), columns: { reference: true } }) : null;
  if (open) return { error: `${t.u.name} still has active applications (e.g. ${open.reference}). Reassign them from the dashboard first.` };
  await db.transaction(async (tx) => {
    await tx.update(s.users).set({ active }).where(eq(s.users.id, t.u.id));
    if (!active) await tx.delete(s.sessions).where(eq(s.sessions.userId, t.u.id));
    await logActivity(tx, { actorId: admin.id, action: active ? "user.reactivated" : "user.deactivated", entityType: "user", entityId: t.u.id, summary: `${admin.name} ${active ? "reactivated" : "deactivated"} ${t.u.name}` });
  });
  revalidatePath("/staff/users");
  return { ok: `${t.u.name} ${active ? "can sign in again" : "can no longer sign in"}.` };
}

export async function changeRole(_: UserState, fd: FormData): Promise<UserState> {
  const admin = await requireUser(["ADMIN"]);
  const t = await target(admin, fd);
  if ("error" in t) return { error: t.error };
  const role = String(fd.get("role") ?? "") as Role;
  if (!ALL.includes(role)) return { error: "Choose a role." };
  if (role === t.u.role) return { error: "That is already their role." };
  if (t.u.role === "ADMIN" && (await wouldRemoveLastAdmin(t.u.id))) return { error: "This is the only active administrator." };
  if (t.u.role === "CONSULTANT") {
    const open = await db.query.applications.findFirst({ where: and(eq(s.applications.consultantId, t.u.id), inArray(s.applications.status, ["ACTIVE", "ON_HOLD"])), columns: { reference: true } });
    if (open) return { error: `Reassign ${t.u.name}'s active applications (e.g. ${open.reference}) before changing their role.` };
  }
  await db.transaction(async (tx) => {
    await tx.update(s.users).set({ role }).where(eq(s.users.id, t.u.id));
    await tx.delete(s.sessions).where(eq(s.sessions.userId, t.u.id)); // new permissions apply from their next sign-in
    await logActivity(tx, { actorId: admin.id, action: "user.role_changed", entityType: "user", entityId: t.u.id, summary: `${admin.name} changed ${t.u.name} from ${label(t.u.role)} to ${label(role)}`, changes: { role: [t.u.role, role] } });
  });
  revalidatePath("/staff/users");
  return { ok: `${t.u.name} is now ${label(role)}. They need to sign in again.` };
}

/**
 * Permanently deletes an account that has nothing to keep (for example a duplicate or spam sign-up, or a staff
 * account created by mistake). Accounts with applications, payments or other records are refused: deactivate them.
 */
export async function deleteAccount(_: UserState, fd: FormData): Promise<UserState> {
  const admin = await requireUser(["ADMIN"]);
  const t = await target(admin, fd);
  if ("error" in t) return { error: t.error };
  if (String(fd.get("confirm") ?? "").trim().toLowerCase() !== t.u.email.toLowerCase()) return { error: `Type ${t.u.email} to confirm the permanent deletion.` };
  const r = await deleteUser(t.u.id, admin);
  if ("error" in r) return { error: r.error };
  revalidatePath("/staff/users");
  // The account's row disappears with it, so the confirmation is shown at the top of the list.
  redirect(`/staff/users?deleted=${encodeURIComponent(t.u.email)}`);
}

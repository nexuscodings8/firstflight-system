"use server";
import { blocked, clear, clientIp, hit, hitIp } from "@/lib/rate-limit";
import { demoLoginBlocked } from "@/lib/demo-accounts";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { sendClientWelcome } from "@/lib/client-welcome";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/db";
import { createSession, destroySession } from "@/lib/session";
import { homeFor, isStaff } from "@/lib/permissions";
import { passwordProblem } from "@/lib/password";
import { createResetToken, findReset } from "@/lib/tokens";
import { sendEmail, siteUrl } from "@/lib/email";
import { safeNext } from "@/lib/safe-next";
import { logActivity } from "@/lib/activity";

export type FormState = { error?: string; fields?: Record<string, string>; staffPortal?: boolean; clientPortal?: boolean } | undefined;
export type ResetState = { error?: string; ok?: string } | undefined;

const RegisterSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email address"),
  phone: z.string().trim().min(7, "Enter a phone number we can reach you on").max(30),
  password: z.string().max(200),
});

export async function register(_: FormState, fd: FormData): Promise<FormState> {
  const raw = Object.fromEntries(["name", "email", "phone", "password"].map((k) => [k, String(fd.get(k) ?? "")]));
  const p = RegisterSchema.safeParse(raw);
  const fields = { name: raw.name, email: raw.email, phone: raw.phone };
  if (!p.success) return { error: p.error.issues[0].message, fields };
  // At most 5 new accounts per address per hour: stops automated sign-ups (and the welcome emails they'd trigger).
  if (!(await hitIp("register", 5, 3_600_000)).ok) return { error: "Too many accounts were created from this connection recently. Try again in an hour, or contact FIRST FLIGHT.", fields };
  // Create Password and Confirm Password must match and be strong enough; only the bcrypt hash is stored.
  const weak = passwordProblem(p.data.password, String(fd.get("confirm") ?? ""), p.data.email);
  if (weak) return { error: weak, fields };
  const exists = await db.query.users.findFirst({ where: eq(s.users.email, p.data.email), columns: { id: true } });
  if (exists) return { error: "An account with this email already exists. Sign in instead.", fields };
  const [u] = await db.insert(s.users).values({ name: p.data.name, email: p.data.email, phone: p.data.phone, passwordHash: await bcrypt.hash(p.data.password, 12), activatedAt: new Date() }).returning({ id: s.users.id });
  await logActivity(db, { actorId: u.id, action: "user.registered", entityType: "user", entityId: u.id, summary: `${p.data.name} created a client account` });
  await createSession(u.id);
  // The welcome email goes out after the response: the client continues straight away, whether or not it arrives.
  const next = safeNext(fd.get("next"));
  after(() => sendClientWelcome(u.id, next));
  redirect(next ?? "/portal");
}

/** Client portal sign-in. Staff and administrators use the separate staff portal (/staff/login). */
export async function login(_: FormState, fd: FormData): Promise<FormState> {
  return signIn(fd, "CLIENT");
}

/** Staff and admin portal sign-in: each role lands on its own dashboard. Client accounts can't sign in here. */
export async function staffLogin(_: FormState, fd: FormData): Promise<FormState> {
  return signIn(fd, "STAFF");
}

async function signIn(fd: FormData, portal: "CLIENT" | "STAFF"): Promise<FormState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const password = String(fd.get("password") ?? "");
  // Slow down password guessing. Per account and address: 8 wrong attempts, then a 15-minute pause. Per account,
  // from any address: 20 wrong attempts in 15 minutes (someone spreading guesses over many connections).
  const key = `login:${(await clientIp()) ?? "unknown"}:${email}`, acct = `login-account:${email}`;
  if ((await blocked(key, 8)) || (await blocked(acct, 20))) return { error: "Too many wrong attempts. Wait 15 minutes, or reset your password.", fields: { email } };
  const u = email ? await db.query.users.findFirst({ where: eq(s.users.email, email) }) : undefined;
  // Same message whether the email or the password is wrong.
  const ok = u ? await bcrypt.compare(password, u.passwordHash) : await bcrypt.compare(password, "$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinva");
  if (!u || !ok) {
    await hit(key, 8, 15 * 60_000);
    const a = await hit(acct, 20, 15 * 60_000);
    // Recorded once per window, for administrators: someone is guessing this account's password.
    if (u && a.count === 20) await logActivity(db, { actorId: null, action: "security.login_throttled", entityType: "user", entityId: u.id, summary: `Sign-in to ${u.email} paused for 15 minutes after 20 wrong passwords (last from ${(await clientIp()) ?? "an unknown address"})` });
    return { error: "Email or password is incorrect.", fields: { email } };
  }
  // Demo accounts (@firstflight.test, shared password) can't sign in on the live site once a real administrator exists.
  if (await demoLoginBlocked(u.email)) return { error: "Demo accounts are switched off on the live site. Sign in with your own account.", fields: { email } };
  if (!u.active) return { error: "This account is deactivated. Contact FIRST FLIGHT.", fields: { email } };
  // Each portal signs in its own accounts only.
  if (portal === "CLIENT" && isStaff(u.role)) return { error: "This is the client portal. Staff and administrators sign in on the Staff portal.", fields: { email }, staffPortal: true };
  if (portal === "STAFF" && !isStaff(u.role)) return { error: "This is the staff portal. Clients sign in on the client portal.", fields: { email }, clientPortal: true };
  await clear(key);
  await createSession(u.id);
  await logActivity(db, { actorId: u.id, action: portal === "STAFF" ? "user.staff_login" : "user.login", entityType: "user", entityId: u.id, summary: `${u.name} signed in to the ${portal === "STAFF" ? "staff" : "client"} portal` });
  if (u.mustChangePassword) redirect("/account/password?required=1");
  const next = safeNext(fd.get("next"));
  // A "next" address is only followed inside the portal the person belongs to.
  const allowed = next && (portal === "STAFF" ? next.startsWith("/staff") : !next.startsWith("/staff"));
  redirect(allowed ? next! : homeFor(u.role));
}

/**
 * Forgot password (both portals): emails a one-hour reset link to the account's own address. The answer is the
 * same whether or not the email has an account, so nobody can probe which emails exist. Staff never see it.
 * The link is sent whichever portal's page was used (a staff member on the client page, or the other way round,
 * still gets it): after the reset the person is signed in to their own portal.
 */
export async function requestPasswordReset(_: ResetState, fd: FormData): Promise<ResetState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase();
  const portal = fd.get("portal") === "staff" ? "STAFF" : "CLIENT";
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "Enter your email address." };
  if (!(await hitIp("reset", 5, 15 * 60_000)).ok) return { error: "Too many requests. Try again in 15 minutes." };
  // And at most 3 reset emails per account per hour, from anywhere.
  if (!(await hit(`reset-account:${email}`, 3, 3_600_000)).ok) return { ok: "If an account exists for this email, we've sent a link to reset the password. It works for 1 hour." };
  const u = await db.query.users.findFirst({ where: eq(s.users.email, email) });
  if (u && u.active) {
    const staff = isStaff(u.role);
    const token = await createResetToken(u.id);
    const status = await sendEmail(u.email, "Reset your FIRST FLIGHT password", `Hello ${u.name},\n\nSomeone (hopefully you) asked to reset the password of your FIRST FLIGHT ${staff ? "staff" : "client"} account (${u.email}). Open this link within 1 hour to choose a new password:\n${siteUrl()}/reset-password?token=${token}\n\nAfter that you are signed in to the ${staff ? "staff portal" : "client portal"}. Next time, sign in at ${siteUrl()}${staff ? "/staff/login" : "/login"}.\n\nIf you didn't ask, ignore this email: your password stays the same.`);
    await logActivity(db, { actorId: u.id, action: "user.password_reset_requested", entityType: "user", entityId: u.id, summary: `Password reset link requested for ${u.name}${(portal === "STAFF") !== staff ? ` (from the ${portal === "STAFF" ? "staff" : "client"} portal page)` : ""}: email ${status === "SENT" ? "sent" : status === "FAILED" ? "NOT sent, the mail server refused it (see Launch checks)" : "not sent, email isn't configured"}` });
  }
  return { ok: "If an account exists for this email, we've sent a link to reset the password. It works for 1 hour." };
}

/** Sets a new password from a reset link, signs out every device, then signs in on the right portal. */
export async function resetPassword(_: ResetState, fd: FormData): Promise<ResetState> {
  const t = await findReset(String(fd.get("token") ?? ""));
  if (!t) return { error: "This reset link has expired or was already used. Ask for a new one." };
  const u = await db.query.users.findFirst({ where: eq(s.users.id, t.userId) });
  if (!u || !u.active) return { error: "This account can't be reset. Contact FIRST FLIGHT." };
  const weak = passwordProblem(String(fd.get("password") ?? ""), String(fd.get("confirm") ?? ""), u.email);
  if (weak) return { error: weak };
  await db.transaction(async (tx) => {
    // A client registered by staff who resets their password instead of using the activation link is activated too.
    await tx.update(s.users).set({ passwordHash: await bcrypt.hash(String(fd.get("password")), 12), mustChangePassword: false, activatedAt: u.activatedAt ?? new Date() }).where(eq(s.users.id, u.id));
    await tx.update(s.accountTokens).set({ usedAt: new Date() }).where(eq(s.accountTokens.id, t.id));
    await tx.delete(s.sessions).where(eq(s.sessions.userId, u.id));
    await logActivity(tx, { actorId: u.id, action: "user.password_reset_done", entityType: "user", entityId: u.id, summary: `${u.name} reset their password from a reset link` });
  });
  await createSession(u.id);
  redirect(homeFor(u.role));
}

export async function logout() {
  await destroySession();
  redirect("/");
}

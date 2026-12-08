"use server";
import { hitIp } from "@/lib/rate-limit";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { and, desc, eq, isNull } from "drizzle-orm";
import { sendActivation } from "@/lib/activation";
import { sendStaffInvite } from "@/lib/staff-invite";
import { db, schema as s } from "@/db";
import { createSession } from "@/lib/session";
import { findActivation } from "@/lib/tokens";
import { logActivity } from "@/lib/activity";
import { passwordProblem } from "@/lib/password";
import { homeFor } from "@/lib/permissions";

export type ActState = { error?: string; ok?: string } | undefined;

export async function activateAccount(_: ActState, fd: FormData): Promise<ActState> {
  const t = await findActivation(String(fd.get("token") ?? ""));
  if (!t) return { error: "This link has expired or was already used. Ask for a new one below, or contact FIRST FLIGHT." };
  const pw = String(fd.get("password") ?? ""), again = String(fd.get("confirm") ?? "");
  const owner = await db.query.users.findFirst({ where: eq(s.users.id, t.userId), columns: { email: true, role: true } });
  const weak = passwordProblem(pw, again, owner?.email);
  if (weak) return { error: weak };
  const done = await db.transaction(async (tx) => {
    // Single use: the token is marked used in the same transaction, only if it's still unused.
    const used = await tx.update(s.accountTokens).set({ usedAt: new Date() }).where(and(eq(s.accountTokens.id, t.id), isNull(s.accountTokens.usedAt))).returning({ id: s.accountTokens.id });
    if (!used.length) return false;
    await tx.update(s.users).set({ passwordHash: await bcrypt.hash(pw, 12), mustChangePassword: false, active: true, activatedAt: new Date() }).where(eq(s.users.id, t.userId));
    const staff = owner && owner.role !== "CLIENT";
    await logActivity(tx, { actorId: t.userId, action: staff ? "staff.activated" : "client.activated", entityType: "user", entityId: t.userId, summary: staff ? "Staff member accepted their invitation and created a password" : "Client activated their portal account and created a password" });
    return true;
  });
  if (!done) return { error: "This activation link was already used. Sign in with your password." };
  await createSession(t.userId);
  redirect(owner && owner.role !== "CLIENT" ? homeFor(owner.role) : "/portal?activated=1");
}

/**
 * A client whose activation link expired asks for a new one. The answer is the same whether or not the email is
 * known, so it can't be used to find out who's a client. At most one new link every 5 minutes.
 */
export async function requestActivationLink(_: ActState, fd: FormData): Promise<ActState> {
  const email = String(fd.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  if (!/^\S+@\S+\.\S+$/.test(email)) return { error: "Enter your email address." };
  if (!(await hitIp("activation", 5, 15 * 60_000)).ok) return { error: "Too many requests. Try again in 15 minutes." };
  const done = { ok: "If this email belongs to a FIRST FLIGHT account that isn't active yet, a new activation link is on its way. Check your inbox (and spam folder)." };
  const u = await db.query.users.findFirst({ where: eq(s.users.email, email) });
  if (!u || !u.active || u.activatedAt || (u.role !== "CLIENT" && !u.mustChangePassword)) return done;
  // Don't flood the inbox: a link that still works and was sent in the last 5 minutes is enough.
  const [last] = await db.select({ createdAt: s.accountTokens.createdAt, expiresAt: s.accountTokens.expiresAt, usedAt: s.accountTokens.usedAt }).from(s.accountTokens).where(and(eq(s.accountTokens.userId, u.id), eq(s.accountTokens.purpose, "ACTIVATE"))).orderBy(desc(s.accountTokens.createdAt)).limit(1);
  if (last && !last.usedAt && +last.expiresAt > Date.now() && Date.now() - +last.createdAt < 5 * 60_000) return done;
  if (u.role === "CLIENT") await sendActivation(u.id, null, { reason: "self" });
  else await sendStaffInvite(u.id, null, "self");
  return done;
}

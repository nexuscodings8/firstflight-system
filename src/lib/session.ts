import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt } from "drizzle-orm";
import { db, schema } from "@/db";
import { demoLoginBlocked } from "./demo-accounts";

export const SESSION_COOKIE = "ff_session";
const SESSION_DAYS = 14; // longest a session can last, however active
/** Signed out after this long without activity (SESSION_IDLE_MINUTES, default 10). */
export const IDLE_MS = Math.max(1, Number(process.env.SESSION_IDLE_MINUTES) || 10) * 60_000;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Creates a session row and sets an httpOnly cookie holding the raw token. */
export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.insert(schema.sessions).values({ id: hash(token), userId, expiresAt, lastSeenAt: new Date() });
  // No expiry date on the cookie: the browser deletes it when it is closed, so reopening needs a new sign-in.
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });
}

/** Returns the signed-in, active user for this request, or null. */
export async function readSessionUser() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const rows = await db
    .select({ id: schema.users.id, name: schema.users.name, email: schema.users.email, role: schema.users.role, active: schema.users.active, mustChangePassword: schema.users.mustChangePassword, employeeNumber: schema.users.employeeNumber, lastSeenAt: schema.sessions.lastSeenAt })
    .from(schema.sessions)
    .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
    .where(and(eq(schema.sessions.id, hash(token)), gt(schema.sessions.expiresAt, new Date())))
    .limit(1);
  const row = rows[0];
  if (!row || !row.active) return null;
  // 10 minutes (IDLE_MS) without activity: the session is over, whatever the page does.
  if (Date.now() - +row.lastSeenAt > IDLE_MS) {
    await db.delete(schema.sessions).where(eq(schema.sessions.id, hash(token)));
    return null;
  }
  const user = { id: row.id, name: row.name, email: row.email, role: row.role, active: row.active, mustChangePassword: row.mustChangePassword, employeeNumber: row.employeeNumber };
  // A demo account signed in before demo accounts were switched off on the live site is signed out too.
  if (user.email.endsWith("@firstflight.test") && (await demoLoginBlocked(user.email))) return null;
  return user;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.delete(schema.sessions).where(eq(schema.sessions.id, hash(token)));
  jar.delete(SESSION_COOKIE);
}

/**
 * Records that the person is using the portal now (called by the page on clicks, typing, scrolling…, at most once
 * a minute). Returns false when the session has already ended.
 */
export async function touchSession() {
  const user = await readSessionUser();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!user || !token) return false;
  await db.update(schema.sessions).set({ lastSeenAt: new Date() }).where(eq(schema.sessions.id, hash(token)));
  return true;
}

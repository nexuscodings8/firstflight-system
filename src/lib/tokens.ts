import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db, schema as s } from "@/db";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

/** A single-use activation link token, valid for 7 days. Only its hash is stored. */
export const ACTIVATION_DAYS = 7;
export async function createActivationToken(userId: string, createdById: string, days = ACTIVATION_DAYS) {
  const token = randomBytes(32).toString("base64url");
  // Any earlier link stops working (replaced, not used).
  await db.update(s.accountTokens).set({ usedAt: new Date(), supersededAt: new Date() }).where(and(eq(s.accountTokens.userId, userId), eq(s.accountTokens.purpose, "ACTIVATE"), isNull(s.accountTokens.usedAt)));
  const [row] = await db.insert(s.accountTokens).values({ userId, tokenHash: hash(token), purpose: "ACTIVATE", expiresAt: new Date(Date.now() + days * 86_400_000), createdById }).returning({ id: s.accountTokens.id });
  return { token, id: row.id };
}

export async function findActivation(token: string) { return findToken(token, "ACTIVATE"); }

/** A single-use password reset link, valid for 1 hour (asked for by the account owner). Only its hash is stored. */
export async function createResetToken(userId: string, hours = 1, createdById = userId) {
  const token = randomBytes(32).toString("base64url");
  await db.update(s.accountTokens).set({ usedAt: new Date() }).where(and(eq(s.accountTokens.userId, userId), eq(s.accountTokens.purpose, "RESET"), isNull(s.accountTokens.usedAt)));
  await db.insert(s.accountTokens).values({ userId, tokenHash: hash(token), purpose: "RESET", expiresAt: new Date(Date.now() + hours * 3_600_000), createdById });
  return token;
}
export async function findReset(token: string) { return findToken(token, "RESET"); }

async function findToken(token: string, purpose: "ACTIVATE" | "RESET") {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) return null;
  const row = await db.query.accountTokens.findFirst({ where: and(eq(s.accountTokens.tokenHash, hash(token)), eq(s.accountTokens.purpose, purpose), isNull(s.accountTokens.usedAt), gt(s.accountTokens.expiresAt, new Date())) });
  return row ?? null;
}

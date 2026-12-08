import "server-only";
import { and, count, eq, notLike } from "drizzle-orm";
import { db, schema as s } from "@/db";

/** The live site: APP_URL is an https address that isn't this computer. */
export const isLiveSite = () => {
  const u = process.env.APP_URL ?? "";
  return /^https:\/\//i.test(u) && !/\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(u);
};

/**
 * Demo accounts (@firstflight.test) all share one published password. On the live site they can't sign in once at
 * least one real administrator (own email, own password) exists, so nobody is ever locked out of administration.
 * ALLOW_DEMO_ACCOUNTS=true turns this off (for a training copy of the system).
 */
export async function demoLoginBlocked(email: string) {
  if (!email.toLowerCase().endsWith("@firstflight.test") || !isLiveSite() || process.env.ALLOW_DEMO_ACCOUNTS === "true") return false;
  const [r] = await db.select({ n: count() }).from(s.users)
    .where(and(eq(s.users.role, "ADMIN"), eq(s.users.active, true), notLike(s.users.email, "%@firstflight.test"), eq(s.users.mustChangePassword, false)));
  return Number(r?.n ?? 0) > 0;
}

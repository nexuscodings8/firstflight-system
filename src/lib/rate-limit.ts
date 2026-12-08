import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { db } from "@/db";

// Fixed-window attempt counters, kept in the database (table rate_limits) so they are shared by every server process
// and survive restarts. Keys are stored as SHA-256 fingerprints: no email or IP address is kept in that table.
// If the database can't be reached, an in-memory counter takes over rather than blocking anyone.
const memory = new Map<string, { n: number; reset: number }>();
const fp = (key: string) => createHash("sha256").update(key).digest("hex");

function memHit(key: string, windowMs: number, now = Date.now()) {
  const b = memory.get(key);
  if (!b || b.reset <= now) { memory.set(key, { n: 1, reset: now + windowMs }); return { n: 1, reset: now + windowMs }; }
  b.n += 1;
  if (memory.size > 10_000) for (const [k, v] of memory) if (v.reset <= now) memory.delete(k);
  return b;
}

/** Counts one attempt for `key`. ok=false once more than `limit` attempts fall in the current window. */
export async function hit(key: string, limit: number, windowMs: number): Promise<{ ok: boolean; retryInS: number; count: number }> {
  const k = fp(key);
  let n: number, reset: number;
  try {
    // One atomic statement: a new or expired window restarts at 1, otherwise the count goes up.
    await db.execute(sql`INSERT INTO rate_limits (k, n, reset_at) VALUES (${k}, 1, DATE_ADD(NOW(3), INTERVAL ${Math.ceil(windowMs) * 1000} MICROSECOND))
      ON DUPLICATE KEY UPDATE n = IF(reset_at <= NOW(3), 1, n + 1), reset_at = IF(reset_at <= NOW(3), VALUES(reset_at), reset_at)`);
    const [rows] = (await db.execute(sql`SELECT n, TIMESTAMPDIFF(MICROSECOND, NOW(3), reset_at) AS left_us FROM rate_limits WHERE k = ${k}`)) as unknown as [{ n: number; left_us: number }[]];
    n = Number(rows[0]?.n ?? 1); reset = Date.now() + Math.max(0, Number(rows[0]?.left_us ?? 0)) / 1000;
    if (Math.random() < 0.01) await db.execute(sql`DELETE FROM rate_limits WHERE reset_at < NOW(3) - INTERVAL 1 DAY`);
  } catch {
    ({ n, reset } = memHit(k, windowMs));
  }
  return { ok: n <= limit, retryInS: n <= limit ? 0 : Math.ceil((reset - Date.now()) / 1000), count: n };
}

/** True when `key` has already used up `limit` in its current window (does not count as an attempt). */
export async function blocked(key: string, limit: number): Promise<boolean> {
  const k = fp(key);
  try {
    const [rows] = (await db.execute(sql`SELECT n FROM rate_limits WHERE k = ${k} AND reset_at > NOW(3)`)) as unknown as [{ n: number }[]];
    return Number(rows[0]?.n ?? 0) >= limit;
  } catch {
    const b = memory.get(k);
    return !!b && b.reset > Date.now() && b.n >= limit;
  }
}

/** Clears a key (e.g. after a successful sign-in). */
export async function clear(key: string) {
  const k = fp(key);
  memory.delete(k);
  try { await db.execute(sql`DELETE FROM rate_limits WHERE k = ${k}`); } catch { /* the window expires anyway */ }
}

/** Addresses of this machine and private networks: the hosting's own proxies, never a visitor on the internet. */
export function internalAddress(ip: string) {
  const v = ip.replace(/^::ffff:/i, "").toLowerCase();
  return v === "::1" || v === "localhost" || v === "unknown" || /^127\./.test(v) || /^10\./.test(v) || /^192\.168\./.test(v) || /^172\.(1[6-9]|2\d|3[01])\./.test(v)
    || /^169\.254\./.test(v) || /^(fc|fd)[0-9a-f]{2}:/.test(v) || /^fe80:/.test(v);
}

/**
 * The visitor's address, or null when it can't be known. Each proxy in front of the app appends the address it sees
 * to X-Forwarded-For (Next.js adds the connecting address when there's none). Reading from the right and skipping
 * the hosting's own internal proxies gives the first address on the internet; entries further left were written
 * by the visitor and could be invented.
 */
export function visitorAddress(xff: string | null | undefined, realIp?: string | null): string | null {
  const list = (xff ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (realIp) list.push(realIp.trim());
  for (let i = list.length - 1; i >= 0; i--) if (!internalAddress(list[i])) return list[i].slice(0, 64);
  return null;
}

export async function clientIp(): Promise<string | null> {
  const h = await headers();
  return visitorAddress(h.get("x-forwarded-for"), h.get("x-real-ip"));
}

/**
 * Counts one attempt per visitor address. Without a known address nothing is counted: otherwise every visitor
 * would share one counter and one person could block everybody (per-account limits still apply).
 */
export async function hitIp(prefix: string, limit: number, windowMs: number) {
  const ip = await clientIp();
  return ip ? hit(`${prefix}:${ip}`, limit, windowMs) : { ok: true, retryInS: 0, count: 0 };
}

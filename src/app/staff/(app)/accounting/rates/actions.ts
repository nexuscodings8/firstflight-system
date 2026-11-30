"use server";
// Exchange rate management (Finance and administrators). A rate is never edited: each change is a new rate with
// the moment it takes effect, so the history stays complete and every payment's snapshot matches it.
import { revalidatePath } from "next/cache";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity } from "@/lib/activity";
import { parseRate, rateText } from "@/lib/fx-calc";
import { syncAll } from "@/lib/accounting/post";

export type RState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, max = 300) => String(fd.get(k) ?? "").trim().slice(0, max);
const refresh = () => { revalidatePath("/staff/accounting", "layout"); revalidatePath("/portal", "layout"); revalidatePath("/staff/applications", "layout"); };

/** Sets a new rate for a currency, taking effect at the given Kigali date and time (now by default). */
export async function setRate(_: RState, fd: FormData): Promise<RState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const currency = str(fd, "currency", 3).toUpperCase(), rate = parseRate(str(fd, "rate", 30)), note = str(fd, "note", 300) || null;
  const when = str(fd, "effectiveFrom", 16);
  if (currency === "RWF") return { error: "RWF is the accounting currency: its rate is always 1." };
  const [cur] = await db.select().from(s.currencies).where(eq(s.currencies.code, currency));
  if (!cur || !cur.active) return { error: "Choose an active currency." };
  if (!rate) return { error: "Enter the rate: how many RWF for 1 unit (up to 6 decimals), above zero." };
  const effectiveFrom = when ? new Date(`${when}:00+02:00`) : new Date();
  if (Number.isNaN(+effectiveFrom)) return { error: "Enter a valid effective date and time." };
  const res = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`fx:${currency}`}))`);
    const [last] = await tx.select().from(s.exchangeRates).where(eq(s.exchangeRates.currency, currency)).orderBy(desc(s.exchangeRates.effectiveFrom)).limit(1);
    // Rate-lock policy: once a currency has a rate, a new one can't take effect before it (history isn't rewritten).
    if (last && +effectiveFrom < +last.effectiveFrom) return { error: `A ${currency} rate already takes effect on ${last.effectiveFrom.toLocaleString("en-GB", { timeZone: "Africa/Kigali" })}. A new rate must take effect after it.` };
    const [r] = await tx.insert(s.exchangeRates).values({ currency, rate, effectiveFrom, note, createdById: user.id }).returning({ id: s.exchangeRates.id });
    await logActivity(tx, { actorId: user.id, action: "fx.rate_set", entityType: "exchange_rate", entityId: r.id,
      summary: `${user.name} set ${rateText(currency, rate)} effective ${effectiveFrom.toLocaleString("en-GB", { timeZone: "Africa/Kigali" })}${last ? ` (previous ${rateText(currency, last.rate)})` : " (first rate)"}${note ? `. Note: ${note}` : ""}` });
    return { ok: `${rateText(currency, rate)} saved. It applies to payments confirmed from ${effectiveFrom.toLocaleString("en-GB", { timeZone: "Africa/Kigali", dateStyle: "medium", timeStyle: "short" })}; earlier payments keep their own rate.` };
  });
  refresh();
  return res;
}

/** Adds a currency clients may pay in (it can be used once it has a rate). */
export async function addCurrency(_: RState, fd: FormData): Promise<RState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const code = str(fd, "code", 3).toUpperCase(), name = str(fd, "name", 60);
  if (!/^[A-Z]{3}$/.test(code)) return { error: "Use the 3-letter ISO code (for example KES)." };
  if (name.length < 2) return { error: "Enter the currency name." };
  const res = await db.transaction(async (tx) => {
    const [row] = await tx.insert(s.currencies).values({ code, name, createdById: user.id }).onConflictDoNothing().returning({ code: s.currencies.code });
    if (!row) return { error: `${code} is already in the list.` };
    await logActivity(tx, { actorId: user.id, action: "fx.currency_added", entityType: "currency", entityId: code, summary: `${user.name} added the currency ${code} (${name})` });
    return { ok: `${code} added. Set its rate before it can be used.` };
  });
  refresh();
  return res;
}

/** Turns a currency on or off for new payments (records already made keep it). */
export async function toggleCurrency(_: RState, fd: FormData): Promise<RState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const code = str(fd, "code", 3);
  if (code === "RWF") return { error: "RWF is always available." };
  const res = await db.transaction(async (tx) => {
    const [c] = await tx.select().from(s.currencies).where(eq(s.currencies.code, code)).for("update");
    if (!c) return { error: "Currency not found." };
    await tx.update(s.currencies).set({ active: !c.active }).where(and(eq(s.currencies.code, code)));
    await logActivity(tx, { actorId: user.id, action: c.active ? "fx.currency_off" : "fx.currency_on", entityType: "currency", entityId: code, summary: `${user.name} ${c.active ? "turned off" : "turned on"} ${code} for new payments` });
    return { ok: `${code} ${c.active ? "turned off for new payments" : "available for payments again"}.` };
  });
  refresh();
  return res;
}

/** Gives earlier records their RWF value at the rate of their own date and posts or restates them in RWF. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function applyRatesToEarlier(_?: RState, __?: FormData): Promise<RState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const n = await db.transaction(async (tx) => {
    const k = await syncAll(tx);
    await logActivity(tx, { actorId: user.id, action: "fx.restate", entityType: "journal", entityId: "fx", summary: `${user.name} applied exchange rates to earlier records: ${k} journal entr${k === 1 ? "y" : "ies"} posted in RWF` });
    return k;
  });
  refresh();
  return { ok: n ? `${n} journal entr${n === 1 ? "y" : "ies"} posted in RWF.` : "Nothing waiting: every record already has its RWF value." };
}

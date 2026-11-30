import "server-only";
// Exchange rates (RWF is the accounting currency): which rate applies at a moment, and payment snapshots.
import { and, asc, desc, eq, lte } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { convert, toRwf } from "./fx-calc";

type Exec = Pick<typeof db, "select">;
export type Rate = { id: string | null; currency: string; rate: string; effectiveFrom: Date | null };
const RWF: Rate = { id: null, currency: "RWF", rate: "1", effectiveFrom: null };

/** The rate in effect at a moment (the latest one that had taken effect by then). RWF is always 1. */
export async function rateAt(x: Exec, currency: string, at: Date): Promise<Rate | null> {
  if (currency === "RWF") return RWF;
  const [r] = await x.select().from(s.exchangeRates).where(and(eq(s.exchangeRates.currency, currency), lte(s.exchangeRates.effectiveFrom, at))).orderBy(desc(s.exchangeRates.effectiveFrom), desc(s.exchangeRates.createdAt)).limit(1);
  return r ? { id: r.id, currency, rate: r.rate, effectiveFrom: r.effectiveFrom } : null;
}
export async function rateById(x: Exec, id: string | null | undefined, currency: string): Promise<Rate | null> {
  if (currency === "RWF") return RWF;
  if (!id) return null;
  const [r] = await x.select().from(s.exchangeRates).where(and(eq(s.exchangeRates.id, id), eq(s.exchangeRates.currency, currency)));
  return r ? { id: r.id, currency, rate: r.rate, effectiveFrom: r.effectiveFrom } : null;
}

/** Active currencies with the rate in effect now (currencies without a rate yet can't be used for payments). */
export async function currentRates(x: Exec = db) {
  const cs = await x.select().from(s.currencies).where(eq(s.currencies.active, true)).orderBy(asc(s.currencies.code));
  const now = new Date();
  const out: (Rate & { name: string })[] = [];
  for (const c of cs) { const r = await rateAt(x, c.code, now); if (r) out.push({ ...r, name: c.name }); }
  return out.sort((a, b) => (a.currency === "RWF" ? -1 : b.currency === "RWF" ? 1 : a.currency.localeCompare(b.currency)));
}

/** "Confirmed" moment for a payment dated on a day: now if it's today, otherwise the end of that day (Kigali). */
export function rateMoment(paidAt: Date, now = new Date()) {
  const day = new Date(+paidAt + 2 * 3_600_000).toISOString().slice(0, 10);
  const end = new Date(`${day}T23:59:59+02:00`);
  return +end < +now ? end : now;
}

export type Snapshot = { originalCents: number; originalCurrency: string; rate: Rate; rwfCents: number; invoiceRate: Rate; invoiceCents: number };
/**
 * What a payment is worth: its RWF value at the paid currency's rate, and what it counts for on the invoice
 * (through RWF when the currencies differ). Returns the missing currency if a rate isn't set.
 */
export async function snapshot(x: Exec, o: { cents: number; currency: string; invoiceCurrency: string; at: Date; rateId?: string | null; invoiceRateId?: string | null }): Promise<Snapshot | { missing: string }> {
  const rate = o.rateId ? await rateById(x, o.rateId, o.currency) : await rateAt(x, o.currency, o.at);
  if (!rate) return { missing: o.currency };
  const invoiceRate = o.invoiceCurrency === o.currency ? rate : o.invoiceRateId ? await rateById(x, o.invoiceRateId, o.invoiceCurrency) : await rateAt(x, o.invoiceCurrency, o.at);
  if (!invoiceRate) return { missing: o.invoiceCurrency };
  const invoiceCents = o.invoiceCurrency === o.currency ? o.cents : convert(o.cents, rate.rate, invoiceRate.rate);
  return { originalCents: o.cents, originalCurrency: o.currency, rate, rwfCents: toRwf(o.cents, rate.rate), invoiceRate, invoiceCents };
}

/** Current rates as plain options for forms and previews (the browser can't read the database). */
export async function rateOptions(x: Exec = db) {
  return (await currentRates(x)).map((r) => ({ currency: r.currency, rate: r.rate, name: r.name, since: r.effectiveFrom ? r.effectiveFrom.toLocaleString("en-GB", { timeZone: "Africa/Kigali", dateStyle: "medium", timeStyle: "short" }) : null }));
}

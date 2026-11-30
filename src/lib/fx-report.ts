import "server-only";
// Exchange-rate history and the list of every record that carries an original currency and its RWF value.
import { and, asc, desc, gte, lt } from "drizzle-orm";
import { db, schema as s } from "@/db";

const day = (d: string) => new Date(`${d}T00:00:00+02:00`);
const next = (d: string) => new Date(+day(d) + 86_400_000);
const c = (v: string | null | undefined) => (v === null || v === undefined ? null : Math.round(Number(v) * 100));

export const rateHistory = () => db.query.exchangeRates.findMany({ orderBy: [asc(s.exchangeRates.currency), desc(s.exchangeRates.effectiveFrom), desc(s.exchangeRates.createdAt)], with: { createdBy: { columns: { name: true, employeeNumber: true } } } });

export type FxRow = { date: Date; kind: string; ref: string; who: string | null; original: number; currency: string; rate: string | null; rwf: number | null; entry: string | null; href: string | null };
/** Payments, refund payouts and expenses in the period, with their original amount, rate and RWF value. */
export async function fxTransactions(from: string, to: string): Promise<FxRow[]> {
  const [pays, refunds, exps, entries] = await Promise.all([
    db.query.payments.findMany({ where: and(gte(s.payments.paidAt, day(from)), lt(s.payments.paidAt, next(to))), with: { invoice: { columns: { currency: true }, with: { application: { columns: { id: true, reference: true }, with: { client: { columns: { name: true } } } } } } } }),
    db.query.refundRequests.findMany({ columns: { id: true, reference: true, currency: true, paymentSchedule: true, applicationId: true } }),
    db.query.expenses.findMany({ where: and(gte(s.expenses.spentOn, day(from)), lt(s.expenses.spentOn, next(to))) }),
    db.select({ id: s.journalEntries.id, sourceType: s.journalEntries.sourceType, sourceId: s.journalEntries.sourceId, number: s.journalEntries.number, currency: s.journalEntries.currency }).from(s.journalEntries),
  ]);
  // The RWF entry for a source: its own entry, or the RWF restatement of an earlier foreign-currency entry.
  const restated = new Map(entries.filter((e) => e.sourceType === "RESTATEMENT").map((e) => [e.sourceId, e.number]));
  const je = new Map(entries.map((e) => [`${e.sourceType}:${e.sourceId}`, e.currency === "RWF" ? e.number : restated.get(e.id) ?? null]));
  const rows: FxRow[] = [];
  for (const p of pays) rows.push({ date: p.paidAt, kind: "Client payment", ref: p.receiptNumber, who: `${p.invoice.application.client.name} · ${p.invoice.application.reference}`, original: c(p.originalAmount ?? p.amount)!, currency: p.originalCurrency ?? p.invoice.currency, rate: p.exchangeRate, rwf: c(p.rwfAmount), entry: je.get(`CLIENT_PAYMENT:${p.id}`) ?? null, href: `/staff/applications/${p.invoice.application.id}` });
  for (const r of refunds) for (const [i, part] of (r.paymentSchedule ?? []).entries()) {
    if (!part.paidAt || part.paidAt < from || part.paidAt > to) continue;
    rows.push({ date: new Date(`${part.paidAt}T12:00:00+02:00`), kind: "Refund payout", ref: `${r.reference} #${i + 1}`, who: null, original: c(part.amount)!, currency: r.currency ?? "USD", rate: part.rate ?? null, rwf: c(part.rwf), entry: je.get(`REFUND_PAYOUT:${r.id}:${i}`) ?? null, href: `/staff/applications/${r.applicationId}` });
  }
  for (const e of exps) rows.push({ date: e.spentOn, kind: "Expense", ref: e.reference, who: e.supplier, original: c(e.amount)!, currency: e.currency, rate: e.exchangeRate, rwf: c(e.rwfAmount), entry: je.get(`EXPENSE:${e.id}`) ?? null, href: null });
  return rows.sort((a, b) => +b.date - +a.date);
}

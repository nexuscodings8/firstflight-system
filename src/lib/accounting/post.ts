// Posting to the books (double entry). Every journal entry comes from a verified business event — an approved
// client payment, a refund payout, a commission payment, a recorded expense — or from an approved adjustment.
// One entry per source (unique index), so processing an event twice never posts twice. The database refuses
// unbalanced entries and any change to posted ones. No "server-only" import: the build-time sync script uses it too.
//
// The books are kept in RWF. A foreign-currency event is posted at its own rate (the rate fixed when the payment
// was confirmed, or the rate in effect on the day for payouts and expenses); the entry keeps the original amount,
// currency and rate so it can be traced back. Entries posted in another currency before RWF accounting are
// restated, never edited: a reversal in the original currency and a new RWF entry at the rate of that day.
import { and, desc, eq, inArray, isNull, lte, ne, notInArray, sql } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as s from "../../db/schema";
import { toRwf } from "../fx-calc";
import { nextCounter } from "../counter";

type Db = MySql2Database<typeof s>;
export type X = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];
type Line = { code?: string; accountId?: string; debit?: number; credit?: number; memo?: string }; // amounts in cents

export const SOURCE_LABEL: Record<string, string> = { CLIENT_PAYMENT: "Client payment", REFUND_PAYOUT: "Refund payout", COMMISSION_PAYMENT: "Commission payment", COMMISSION_ACCRUAL: "Commission earned", EXPENSE: "Expense", ADJUSTMENT: "Adjustment", RESTATEMENT: "Restated in RWF", RESTATEMENT_REVERSAL: "Restatement reversal" };
export const METHOD_ACCOUNT: Record<string, string> = { CASH: "1000", BANK_TRANSFER: "1010", MOBILE_MONEY: "1020", CARD: "1030", LOAN: "1150" };
export const SERVICE_ACCOUNT: Record<string, string> = { WORK: "4000", STUDY: "4010", VISA: "4020" };
const c2 = (c: number) => (c / 100).toFixed(2);
const cents = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);
type Fx = { amount: number; currency: string; rate: string }; // original amount (cents), currency and rate

/** The rate (RWF for 1 unit) in effect at a moment, or null when none has been set. RWF is 1. */
export async function rateOn(x: X, currency: string, at: Date): Promise<string | null> {
  if (currency === "RWF") return "1";
  const [r] = await x.select({ rate: s.exchangeRates.rate }).from(s.exchangeRates).where(and(eq(s.exchangeRates.currency, currency), lte(s.exchangeRates.effectiveFrom, at))).orderBy(desc(s.exchangeRates.effectiveFrom), desc(s.exchangeRates.createdAt)).limit(1);
  return r?.rate ?? null;
}
/** End of a Kigali day (a payout or expense dated that day uses the rate in effect then, or now if it's today). */
const dayMoment = (d: Date) => { const end = new Date(`${new Date(+d + 2 * 3_600_000).toISOString().slice(0, 10)}T23:59:59+02:00`); return +end < Date.now() ? end : new Date(); };

/** Lines in a foreign currency → RWF lines at one rate; any rounding cent goes on the largest line so it balances. */
export function rwfLines(lines: Line[], rate: string): Line[] {
  const out = lines.map((l) => ({ ...l, debit: l.debit ? toRwf(l.debit, rate) : 0, credit: l.credit ? toRwf(l.credit, rate) : 0 }));
  const diff = out.reduce((n, l) => n + (l.debit ?? 0) - (l.credit ?? 0), 0);
  if (diff) {
    const side = diff > 0 ? "credit" : "debit";
    const big = out.filter((l) => (l[side] ?? 0) > 0).sort((a, b) => (b[side] ?? 0) - (a[side] ?? 0))[0];
    big[side] = (big[side] ?? 0) + Math.abs(diff);
  }
  return out;
}

async function nextNumber(x: X, prefix: string, date: Date) {
  const key = `${prefix}-${date.getFullYear()}`;
  return `${prefix}-${date.getFullYear()}-${String(await nextCounter(x as never, key)).padStart(4, "0")}`;
}

async function accountIds(x: X, codes: string[]) {
  const rows = codes.length ? await x.select({ id: s.ledgerAccounts.id, code: s.ledgerAccounts.code }).from(s.ledgerAccounts).where(inArray(s.ledgerAccounts.code, codes)) : [];
  return new Map(rows.map((r) => [r.code, r.id]));
}

/** The lines of an entry (zero lines dropped), refused unless debits equal credits over at least two lines.
 * (Double entry is enforced here and re-checked in the database right after posting: MariaDB can't defer a
 * check to commit time as PostgreSQL did.) */
export function balancedLines(input: Line[], what: string) {
  const lines = input.filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0);
  const dr = lines.reduce((n, l) => n + (l.debit ?? 0), 0), cr = lines.reduce((n, l) => n + (l.credit ?? 0), 0);
  if (lines.length < 2 || dr !== cr || dr <= 0) throw new Error(`Journal entry for ${what} is not balanced (debits ${dr}, credits ${cr})`);
  return lines;
}

/** Posts one balanced entry for a source, or returns the existing one (never a second). */
export async function postEntry(x: X, e: {
  sourceType: string; sourceId: string; sourceRef?: string | null; date: Date; description: string; currency: string; lines: Line[];
  applicationId?: string | null; clientId?: string | null; invoiceId?: string | null; recordedById?: string | null; process: string; reversesId?: string | null; fx?: Fx | null;
}) {
  const [existing] = await x.select({ id: s.journalEntries.id, number: s.journalEntries.number }).from(s.journalEntries).where(and(eq(s.journalEntries.sourceType, e.sourceType), eq(s.journalEntries.sourceId, e.sourceId))).limit(1);
  if (existing) return { ...existing, created: false };
  const lines = balancedLines(e.lines, `${e.sourceType} ${e.sourceId}`);
  const ids = await accountIds(x, lines.filter((l) => l.code).map((l) => l.code!));
  const number = await nextNumber(x, "JE", e.date);
  const [je] = await x.insert(s.journalEntries).values({
    number, entryDate: e.date, description: e.description.slice(0, 500), currency: e.currency, sourceType: e.sourceType, sourceId: e.sourceId, sourceRef: e.sourceRef ?? null,
    applicationId: e.applicationId ?? null, clientId: e.clientId ?? null, invoiceId: e.invoiceId ?? null, recordedById: e.recordedById ?? null, process: e.process, reversesId: e.reversesId ?? null,
    ...(e.fx && e.fx.currency !== e.currency ? { originalAmount: c2(e.fx.amount), originalCurrency: e.fx.currency, exchangeRate: e.fx.rate } : {}),
  }).onConflictDoNothing().returning({ id: s.journalEntries.id, number: s.journalEntries.number });
  if (!je) return null; // posted concurrently by another request
  await x.insert(s.journalLines).values(lines.map((l) => {
    const accountId = l.accountId ?? ids.get(l.code!);
    if (!accountId) throw new Error(`Unknown account ${l.code}`);
    return { entryId: je.id, accountId, debit: c2(l.debit ?? 0), credit: c2(l.credit ?? 0), memo: l.memo ?? null };
  }));
  // Re-check what the database now holds for this entry (the transaction is rolled back if it doesn't balance).
  const [chk] = await x.select({ d: sql<string>`coalesce(sum(${s.journalLines.debit}), 0)`, c: sql<string>`coalesce(sum(${s.journalLines.credit}), 0)`, n: sql<number>`count(*)` })
    .from(s.journalLines).where(eq(s.journalLines.entryId, je.id));
  if (Number(chk.n) < 2 || chk.d !== chk.c) throw new Error(`Journal entry ${je.number} is not balanced (debits ${chk.d}, credits ${chk.c})`);
  return { ...je, created: true };
}

/**
 * An approved client payment, in RWF: cash/bank/mobile money (or the loan partner) up, service fee income up.
 * The RWF value is the one fixed when the payment was confirmed. An earlier payment recorded before rates existed
 * gets its snapshot once (the rate in effect on its date); without that rate it waits (null).
 */
export async function postClientPayment(x: X, paymentId: string) {
  const [p] = await x.select({ p: s.payments, inv: s.invoices, app: s.applications }).from(s.payments)
    .innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).innerJoin(s.applications, eq(s.applications.id, s.invoices.applicationId)).where(eq(s.payments.id, paymentId));
  if (!p) return null;
  const snap = await paymentSnapshot(x, p.p, p.inv.currency);
  if (!snap) return null;
  const asset = p.p.loanFunded ? "1150" : METHOD_ACCOUNT[p.p.method] ?? "1010";
  return postEntry(x, {
    sourceType: "CLIENT_PAYMENT", sourceId: p.p.id, sourceRef: p.p.receiptNumber, date: p.p.paidAt, currency: "RWF", fx: { amount: snap.orig, currency: snap.currency, rate: snap.rate },
    description: `Client payment ${p.p.receiptNumber} for ${p.inv.number} (${p.app.reference}), reference ${p.p.reference}`,
    lines: [{ code: asset, debit: snap.rwf, memo: p.p.reference }, { code: SERVICE_ACCOUNT[p.app.service] ?? "4100", credit: snap.rwf, memo: p.inv.number }],
    applicationId: p.app.id, clientId: p.app.clientId, invoiceId: p.inv.id, recordedById: p.p.recordedById,
    process: p.p.historical ? "Earlier payment validated by Finance" : "Client payment approved by Finance",
  });
}

/** A payment's permanent snapshot; fills it once for an earlier payment that has none (the database allows only that). */
export async function paymentSnapshot(x: X, p: typeof s.payments.$inferSelect, invoiceCurrency: string) {
  if (p.rwfAmount !== null && p.exchangeRate !== null) return { orig: cents(p.originalAmount ?? p.amount), currency: p.originalCurrency ?? invoiceCurrency, rate: p.exchangeRate, rwf: cents(p.rwfAmount) };
  const currency = p.originalCurrency ?? invoiceCurrency, orig = cents(p.originalAmount ?? p.amount);
  const rate = await rateOn(x, currency, dayMoment(p.paidAt));
  if (!rate) return null;
  const rwf = toRwf(orig, rate);
  await x.update(s.payments).set({ originalAmount: c2(orig), originalCurrency: currency, exchangeRate: rate, rwfAmount: c2(rwf), invoiceRate: p.invoiceRate ?? (currency === invoiceCurrency ? rate : null), rateAppliedAt: new Date() }).where(eq(s.payments.id, p.id));
  return { orig, currency, rate, rwf };
}

/** One paid part of an approved refund, in RWF: refunds (contra-income) up, the account it was paid from down. */
export async function postRefundPayout(x: X, refundId: string, part: number) {
  const [r] = await x.select().from(s.refundRequests).where(eq(s.refundRequests.id, refundId));
  const p = r?.paymentSchedule?.[part];
  if (!r || !p?.paidAt) return null;
  const currency = r.currency ?? "USD", date = new Date(`${p.paidAt}T12:00:00+02:00`), orig = cents(p.amount);
  let rate = p.rate ?? null, rwf = p.rwf ? cents(p.rwf) : null;
  if (!rate || rwf === null) {
    rate = await rateOn(x, currency, dayMoment(date));
    if (!rate) return null;
    rwf = toRwf(orig, rate);
    const sched = r.paymentSchedule!.map((q, i) => (i === part ? { ...q, rate: rate!, rwf: c2(rwf!) } : q));
    await x.update(s.refundRequests).set({ paymentSchedule: sched }).where(eq(s.refundRequests.id, r.id));
  }
  const [app] = await x.select({ reference: s.applications.reference }).from(s.applications).where(eq(s.applications.id, r.applicationId));
  return postEntry(x, {
    sourceType: "REFUND_PAYOUT", sourceId: `${r.id}:${part}`, sourceRef: r.reference, date, currency: "RWF", fx: { amount: orig, currency, rate },
    description: `Refund ${r.reference} payment ${part + 1} of ${r.paymentSchedule!.length} (${app?.reference}), reference ${p.reference}`,
    lines: [{ code: "4900", debit: rwf, memo: r.reference }, { code: METHOD_ACCOUNT[p.method ?? "BANK_TRANSFER"] ?? "1010", credit: rwf, memo: p.reference }],
    applicationId: r.applicationId, clientId: r.clientId, recordedById: p.recordedById ?? r.processedById, process: "Refund payment recorded by Finance",
  });
}

/** A commission paid to a consultant: commission expense up, the account it was paid from down. */
export async function postCommissionPayment(x: X, paymentId: string) {
  const [p] = await x.select({ p: s.commissionPayments, name: s.users.name }).from(s.commissionPayments).innerJoin(s.users, eq(s.users.id, s.commissionPayments.consultantId)).where(eq(s.commissionPayments.id, paymentId));
  if (!p) return null;
  const orig = cents(p.p.amount), rate = await rateOn(x, p.p.currency, dayMoment(p.p.paidOn));
  if (!rate) return null;
  const amount = toRwf(orig, rate);
  return postEntry(x, {
    sourceType: "COMMISSION_PAYMENT", sourceId: p.p.id, sourceRef: p.p.reference, date: p.p.paidOn, currency: "RWF", fx: { amount: orig, currency: p.p.currency, rate },
    description: `Commission payment ${p.p.reference} to ${p.name}${p.p.paymentReference ? `, reference ${p.p.paymentReference}` : ""}`,
    // The commission was booked as owed (2100) when it was earned; paying it clears the payable.
    lines: [{ code: "2100", debit: amount, memo: p.name }, { code: METHOD_ACCOUNT[p.p.method] ?? "1010", credit: amount, memo: p.p.paymentReference ?? undefined }],
    recordedById: p.p.recordedById, process: "Commission payment recorded by Finance",
  });
}

/** A business expense recorded by Finance. */
export async function postExpense(x: X, expenseId: string) {
  const [e] = await x.select().from(s.expenses).where(eq(s.expenses.id, expenseId));
  if (!e) return null;
  const orig = cents(e.amount);
  let rate = e.exchangeRate, amount = e.rwfAmount !== null ? cents(e.rwfAmount) : null;
  if (!rate || amount === null) {
    rate = await rateOn(x, e.currency, dayMoment(e.spentOn));
    if (!rate) return null;
    amount = toRwf(orig, rate);
    await x.update(s.expenses).set({ exchangeRate: rate, rwfAmount: c2(amount) }).where(eq(s.expenses.id, e.id));
  }
  return postEntry(x, {
    sourceType: "EXPENSE", sourceId: e.id, sourceRef: e.reference, date: e.spentOn, currency: "RWF", fx: { amount: orig, currency: e.currency, rate },
    description: `Expense ${e.reference}: ${e.description}${e.supplier ? ` (${e.supplier})` : ""}`,
    lines: [{ accountId: e.accountId, debit: amount, memo: e.supplier ?? undefined }, { accountId: e.paidFromId, credit: amount, memo: e.paymentReference ?? undefined }],
    recordedById: e.recordedById, process: "Expense recorded by Finance",
  });
}

/** An approved adjustment (correction, reconciliation difference or reversal). */
export async function postAdjustment(x: X, adjustmentId: string) {
  const [a] = await x.select().from(s.accountingAdjustments).where(eq(s.accountingAdjustments.id, adjustmentId));
  if (!a || a.status !== "APPROVED") return null;
  // A reversal mirrors its entry in that entry's currency; any other adjustment is posted in RWF.
  let lines: Line[] = a.lines.map((l) => ({ accountId: l.accountId, debit: cents(l.debit), credit: cents(l.credit), memo: l.memo }));
  let currency = a.currency, fx: Fx | null = null;
  if (a.kind !== "REVERSAL" && a.currency !== "RWF") {
    const rate = await rateOn(x, a.currency, dayMoment(a.entryDate));
    if (!rate) return null;
    fx = { amount: lines.reduce((n, l) => n + (l.debit ?? 0), 0), currency: a.currency, rate };
    lines = rwfLines(lines, rate); currency = "RWF";
  }
  const je = await postEntry(x, {
    sourceType: "ADJUSTMENT", sourceId: a.id, sourceRef: a.reference, date: a.entryDate, currency, fx,
    description: `${a.kind === "REVERSAL" ? "Reversal" : "Adjustment"} ${a.reference}: ${a.description}`,
    lines,
    recordedById: a.decidedById, process: `Adjustment proposed and approved (${a.kind.toLowerCase()})`, reversesId: a.kind === "REVERSAL" ? a.relatedEntryId : null,
  });
  if (je?.created) {
    await x.update(s.accountingAdjustments).set({ journalEntryId: je.id }).where(eq(s.accountingAdjustments.id, a.id));
    if (a.kind === "REVERSAL" && a.relatedEntryId) await x.update(s.journalEntries).set({ reversedById: je.id }).where(and(eq(s.journalEntries.id, a.relatedEntryId), isNull(s.journalEntries.reversedById)));
  }
  return je;
}

/** Entries still in another currency that should be restated in RWF (not reversals, not already reversed). */
const foreignOpen = (x: X) => x.select().from(s.journalEntries).where(and(ne(s.journalEntries.currency, "RWF"), isNull(s.journalEntries.reversedById), isNull(s.journalEntries.reversesId), notInArray(s.journalEntries.sourceType, ["RESTATEMENT", "RESTATEMENT_REVERSAL"])));

/**
 * Restates an entry posted in another currency: a reversal in that currency (so those books net to zero, the
 * original stays as it was) and the same entry in RWF at the rate of its day (a client payment: its own fixed
 * rate). Both keep the original date, so period reports stay right. Returns false when the rate isn't set yet.
 */
export async function restateEntry(x: X, e: typeof s.journalEntries.$inferSelect) {
  let rate: string | null = null;
  if (e.sourceType === "CLIENT_PAYMENT") {
    const [p] = await x.select({ p: s.payments, cur: s.invoices.currency }).from(s.payments).innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).where(eq(s.payments.id, e.sourceId));
    const snap = p ? await paymentSnapshot(x, p.p, p.cur) : null;
    if (snap && snap.currency === e.currency) rate = snap.rate;
  }
  rate ??= await rateOn(x, e.currency, dayMoment(e.entryDate));
  if (!rate) return false;
  const src = (await x.select().from(s.journalLines).where(eq(s.journalLines.entryId, e.id))).map((l) => ({ accountId: l.accountId, debit: cents(l.debit), credit: cents(l.credit), memo: l.memo ?? undefined }));
  const total = src.reduce((n, l) => n + (l.debit ?? 0), 0);
  const base = { sourceId: e.id, sourceRef: e.number, date: e.entryDate, applicationId: e.applicationId, clientId: e.clientId, invoiceId: e.invoiceId, recordedById: e.recordedById };
  const rev = await postEntry(x, { ...base, sourceType: "RESTATEMENT_REVERSAL", currency: e.currency, reversesId: e.id, process: "Restated in RWF (accounting currency)",
    description: `Reversal of ${e.number} (${e.currency}) for restatement in RWF`, lines: src.map((l) => ({ ...l, debit: l.credit, credit: l.debit })) });
  await postEntry(x, { ...base, sourceType: "RESTATEMENT", currency: "RWF", fx: { amount: total, currency: e.currency, rate }, process: `Restated in RWF from ${e.number}`,
    description: `${e.description} [restated from ${e.number}]`, lines: rwfLines(src, rate) });
  if (rev?.created) await x.update(s.journalEntries).set({ reversedById: rev.id }).where(and(eq(s.journalEntries.id, e.id), isNull(s.journalEntries.reversedById)));
  return true;
}

/** Statuses in which a commission is owed to the consultant (booked as an expense and a payable). */
const OWED = ["EARNED", "APPROVED", "PARTIALLY_PAID", "PAID", "ADJUSTED"];
const cn = (v: string | null) => Math.round(Number(v ?? 0) * 100);

/**
 * Keeps the books in step with a commission: what it's owed for is an expense and a "Commissions payable"
 * (2100) liability, posted as it's earned, corrected, cancelled or reversed. Paying it then clears the payable.
 * Commissions paid before accrual accounting keep their earlier booking (legacyPaid).
 */
export async function accrueCommission(tx: X, commissionId: string, actorId: string | null) {
  const [c] = await tx.select().from(s.commissions).where(eq(s.commissions.id, commissionId)).for("update");
  if (!c) return;
  const target = (OWED.includes(c.status) ? cn(c.amount) : cn(c.paidAmount)) - cn(c.legacyPaid);
  const delta = target - cn(c.accruedAmount);
  if (!delta) return;
  const [{ n }] = await tx.select({ n: sql<number>`count(*)` }).from(s.journalEntries).where(and(eq(s.journalEntries.sourceType, "COMMISSION_ACCRUAL"), sql`${s.journalEntries.sourceId} like ${`${c.id}:%`}`));
  const [k] = await tx.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, c.consultantId));
  const amt = Math.abs(delta), up = delta > 0;
  await postEntry(tx, {
    sourceType: "COMMISSION_ACCRUAL", sourceId: `${c.id}:${n + 1}`, sourceRef: c.reference, date: new Date(), currency: "RWF",
    description: `${up ? "Commission owed" : "Commission no longer owed"}: ${c.reference} (${k?.name}), status ${c.status.toLowerCase().replace("_", " ")}`,
    lines: up ? [{ code: "5000", debit: amt, memo: c.reference }, { code: "2100", credit: amt, memo: k?.name }] : [{ code: "2100", debit: amt, memo: k?.name }, { code: "5000", credit: amt, memo: c.reference }],
    applicationId: c.applicationId, clientId: c.clientId, recordedById: actorId, process: up ? "Commission earned (accrued)" : "Commission cancelled, reversed or reduced",
  });
  await tx.update(s.commissions).set({ accruedAmount: c2(target) }).where(eq(s.commissions.id, c.id));
}

/** Commissions whose books differ from what is owed (accrued amount out of step). */
const accrualDue = (x: X) => x.select({ id: s.commissions.id }).from(s.commissions).where(sql`${s.commissions.accruedAmount} <> (case when ${s.commissions.status} in ('EARNED','APPROVED','PARTIALLY_PAID','PAID','ADJUSTED') then ${s.commissions.amount} else ${s.commissions.paidAmount} end) - ${s.commissions.legacyPaid}`);

/** Posts every verified event that has no entry yet and restates earlier foreign-currency entries. Idempotent. */
export async function syncAll(x: X) {
  let n = 0;
  const posted = (type: string) => x.select({ id: s.journalEntries.sourceId }).from(s.journalEntries).where(eq(s.journalEntries.sourceType, type));
  for (const p of await x.select({ id: s.payments.id }).from(s.payments).where(notInArray(s.payments.id, posted("CLIENT_PAYMENT")))) if ((await postClientPayment(x, p.id))?.created) n++;
  for (const p of await x.select({ id: s.commissionPayments.id }).from(s.commissionPayments).where(notInArray(s.commissionPayments.id, posted("COMMISSION_PAYMENT")))) if ((await postCommissionPayment(x, p.id))?.created) n++;
  for (const e of await x.select({ id: s.expenses.id }).from(s.expenses).where(notInArray(s.expenses.id, posted("EXPENSE")))) if ((await postExpense(x, e.id))?.created) n++;
  for (const a of await x.select({ id: s.accountingAdjustments.id }).from(s.accountingAdjustments).where(and(eq(s.accountingAdjustments.status, "APPROVED"), isNull(s.accountingAdjustments.journalEntryId)))) if ((await postAdjustment(x, a.id))?.created) n++;
  const done = new Set((await posted("REFUND_PAYOUT")).map((r) => r.id));
  for (const r of await x.select({ id: s.refundRequests.id, sched: s.refundRequests.paymentSchedule }).from(s.refundRequests).where(eq(s.refundRequests.kind, "REFUND")))
    for (const [i, part] of (r.sched ?? []).entries()) if (part.paidAt && !done.has(`${r.id}:${i}`)) if ((await postRefundPayout(x, r.id, i))?.created) n++;
  for (const c of await accrualDue(x)) { await accrueCommission(x, c.id, null); n++; }
  for (const e of await foreignOpen(x)) if (await restateEntry(x, e)) n += 2;
  // Earlier payments already in RWF books but without their snapshot (RWF payments are filled by the migration).
  for (const p of await x.select({ p: s.payments, cur: s.invoices.currency }).from(s.payments).innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).where(isNull(s.payments.rwfAmount))) await paymentSnapshot(x, p.p, p.cur);
  return n;
}

/** How many verified events have no entry (shown on the accounting dashboard; should be 0). */
export async function unpostedCount(x: X) {
  const posted = (type: string) => x.select({ id: s.journalEntries.sourceId }).from(s.journalEntries).where(eq(s.journalEntries.sourceType, type));
  const [a] = await x.select({ n: sql<number>`count(*)` }).from(s.payments).where(notInArray(s.payments.id, posted("CLIENT_PAYMENT")));
  const [b] = await x.select({ n: sql<number>`count(*)` }).from(s.commissionPayments).where(notInArray(s.commissionPayments.id, posted("COMMISSION_PAYMENT")));
  const [c] = await x.select({ n: sql<number>`count(*)` }).from(s.expenses).where(notInArray(s.expenses.id, posted("EXPENSE")));
  const done = new Set((await posted("REFUND_PAYOUT")).map((r) => r.id));
  const refunds = await x.select({ id: s.refundRequests.id, sched: s.refundRequests.paymentSchedule }).from(s.refundRequests).where(eq(s.refundRequests.kind, "REFUND"));
  const d = refunds.reduce((n, r) => n + (r.sched ?? []).filter((p, i) => p.paidAt && !done.has(`${r.id}:${i}`)).length, 0);
  const e = (await foreignOpen(x)).length;
  return a.n + b.n + c.n + d + e + (await accrualDue(x)).length;
}

/** Currencies that have records waiting for an exchange rate (they post as soon as Finance sets the rate). */
export async function currenciesNeedingRates(x: X) {
  const have = new Set((await x.selectDistinct({ c: s.exchangeRates.currency }).from(s.exchangeRates)).map((r) => r.c)); have.add("RWF");
  const used = new Set<string>();
  for (const r of await x.selectDistinct({ c: s.journalEntries.currency }).from(s.journalEntries).where(and(isNull(s.journalEntries.reversedById), isNull(s.journalEntries.reversesId)))) used.add(r.c);
  for (const r of await x.selectDistinct({ c: sql<string>`coalesce(${s.payments.originalCurrency}, ${s.invoices.currency})` }).from(s.payments).innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).where(isNull(s.payments.rwfAmount))) used.add(r.c);
  for (const r of await x.selectDistinct({ c: s.expenses.currency }).from(s.expenses).where(isNull(s.expenses.rwfAmount))) used.add(r.c);
  return [...used].filter((c) => !have.has(c)).sort();
}

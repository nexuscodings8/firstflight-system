import "server-only";
// Accounting reports, all computed from posted journal lines (never from typed-in totals). Amounts are kept
// per currency: a report is always for one currency, as recorded (no exchange-rate conversion).
import { and, asc, desc, eq, gte, inArray, lt, sql, type SQL } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { cents } from "@/lib/commission-calc";
import { SOURCE_LABEL } from "./post";

export type Account = typeof s.ledgerAccounts.$inferSelect;
export const TYPE_LABEL: Record<string, string> = { ASSET: "Assets", LIABILITY: "Liabilities", EQUITY: "Equity", INCOME: "Income", EXPENSE: "Expenses" };
/** Debit-normal accounts grow with debits: assets and expenses, plus contra income (refunds). */
export const debitNormal = (a: Pick<Account, "type" | "contra">) => (a.type === "ASSET" || a.type === "EXPENSE") !== a.contra;

const day = (d: string) => new Date(`${d}T00:00:00+02:00`);
const next = (d: string) => new Date(+day(d) + 86_400_000);
export const kigaliToday = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
export const validDate = (v?: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export async function accounts() {
  return db.select().from(s.ledgerAccounts).orderBy(asc(s.ledgerAccounts.code));
}
export async function currencies() {
  const r = await db.selectDistinct({ c: s.journalEntries.currency }).from(s.journalEntries);
  const list = r.map((x) => x.c).sort();
  return list.length ? list : ["RWF"];
}

/** Debit and credit totals per account for one currency, between two dates (inclusive), or up to a date. */
export async function totals(o: { currency: string; from?: string | null; to: string }) {
  const w: SQL[] = [eq(s.journalEntries.currency, o.currency), lt(s.journalEntries.entryDate, next(o.to))];
  if (o.from) w.push(gte(s.journalEntries.entryDate, day(o.from)));
  const rows = await db.select({ accountId: s.journalLines.accountId, debit: sql<string>`coalesce(sum(${s.journalLines.debit}),0)`, credit: sql<string>`coalesce(sum(${s.journalLines.credit}),0)` })
    .from(s.journalLines).innerJoin(s.journalEntries, eq(s.journalEntries.id, s.journalLines.entryId)).where(and(...w)).groupBy(s.journalLines.accountId);
  return new Map(rows.map((r) => [r.accountId, { debit: cents(r.debit), credit: cents(r.credit) }]));
}

type Row = { code: string; name: string; amount: number; accountId: string };
const rowsOf = (accs: Account[], t: Map<string, { debit: number; credit: number }>, type: string, sign: (a: Account, x: { debit: number; credit: number }) => number) =>
  accs.filter((a) => a.type === type).map((a) => { const x = t.get(a.id) ?? { debit: 0, credit: 0 }; return { code: a.code, name: a.name, accountId: a.id, amount: sign(a, x) }; }).filter((r) => r.amount !== 0);
const sum = (r: Row[]) => r.reduce((n, x) => n + x.amount, 0);

export async function trialBalance(currency: string, to: string) {
  const [accs, t] = await Promise.all([accounts(), totals({ currency, to })]);
  const rows = accs.map((a) => { const x = t.get(a.id) ?? { debit: 0, credit: 0 }; const bal = x.debit - x.credit; return { code: a.code, name: a.name, type: a.type, accountId: a.id, debit: bal > 0 ? bal : 0, credit: bal < 0 ? -bal : 0 }; }).filter((r) => r.debit || r.credit);
  const debit = rows.reduce((n, r) => n + r.debit, 0), credit = rows.reduce((n, r) => n + r.credit, 0);
  return { rows, debit, credit, balanced: debit === credit };
}

export async function incomeStatement(currency: string, from: string, to: string) {
  const [accs, t] = await Promise.all([accounts(), totals({ currency, from, to })]);
  const income = rowsOf(accs, t, "INCOME", (_a, x) => x.credit - x.debit); // refunds (contra) come out negative
  const expenses = rowsOf(accs, t, "EXPENSE", (_a, x) => x.debit - x.credit);
  return { income, expenses, totalIncome: sum(income), totalExpenses: sum(expenses), net: sum(income) - sum(expenses) };
}

export async function balanceSheet(currency: string, to: string) {
  const [accs, t] = await Promise.all([accounts(), totals({ currency, to })]);
  const assets = rowsOf(accs, t, "ASSET", (_a, x) => x.debit - x.credit);
  const liabilities = rowsOf(accs, t, "LIABILITY", (_a, x) => x.credit - x.debit);
  const equity = rowsOf(accs, t, "EQUITY", (_a, x) => x.credit - x.debit);
  const earnings = sum(rowsOf(accs, t, "INCOME", (_a, x) => x.credit - x.debit)) - sum(rowsOf(accs, t, "EXPENSE", (_a, x) => x.debit - x.credit));
  const totalEquity = sum(equity) + earnings;
  return { assets, liabilities, equity, earnings, totalAssets: sum(assets), totalLiabilities: sum(liabilities), totalEquity, balanced: sum(assets) === sum(liabilities) + totalEquity };
}

/** Direct-method cash flow: every movement on cash accounts, grouped by what the other side of the entry was. */
export async function cashFlow(currency: string, from: string, to: string) {
  const accs = await accounts();
  const cashIds = new Set(accs.filter((a) => a.cash).map((a) => a.id));
  const byId = new Map(accs.map((a) => [a.id, a]));
  const opening = [...(await totals({ currency, to: new Date(+day(from) - 86_400_000).toISOString().slice(0, 10) })).entries()].filter(([id]) => cashIds.has(id)).reduce((n, [, x]) => n + x.debit - x.credit, 0);
  const lines = await db.select({ entryId: s.journalLines.entryId, accountId: s.journalLines.accountId, debit: s.journalLines.debit, credit: s.journalLines.credit })
    .from(s.journalLines).innerJoin(s.journalEntries, eq(s.journalEntries.id, s.journalLines.entryId))
    .where(and(eq(s.journalEntries.currency, currency), gte(s.journalEntries.entryDate, day(from)), lt(s.journalEntries.entryDate, next(to))));
  const byEntry = new Map<string, typeof lines>();
  for (const l of lines) byEntry.set(l.entryId, [...(byEntry.get(l.entryId) ?? []), l]);
  const groups = new Map<string, { label: string; activity: string; inflow: number; outflow: number }>();
  for (const ls of byEntry.values()) {
    const delta = ls.filter((l) => cashIds.has(l.accountId)).reduce((n, l) => n + cents(l.debit) - cents(l.credit), 0);
    if (!delta) continue;
    const other = ls.filter((l) => !cashIds.has(l.accountId)).map((l) => byId.get(l.accountId)!).sort((a, b) => a.code.localeCompare(b.code))[0];
    const activity = !other ? "Operating" : other.type === "INCOME" || other.type === "EXPENSE" ? "Operating" : other.type === "ASSET" ? "Investing" : "Financing";
    const key = other ? other.code : "transfer";
    const g = groups.get(key) ?? { label: other ? `${other.code} ${other.name}` : "Transfers between cash accounts", activity, inflow: 0, outflow: 0 };
    if (delta > 0) g.inflow += delta; else g.outflow += -delta;
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => a.activity.localeCompare(b.activity) || a.label.localeCompare(b.label));
  const inflow = rows.reduce((n, r) => n + r.inflow, 0), outflow = rows.reduce((n, r) => n + r.outflow, 0);
  return { opening, rows, inflow, outflow, net: inflow - outflow, closing: opening + inflow - outflow };
}

/** One account's ledger for a period: opening balance, each line with a running balance, closing balance. */
export async function ledger(o: { accountId: string; currency: string; from: string; to: string; sourceType?: string | null }) {
  const [acc] = await db.select().from(s.ledgerAccounts).where(eq(s.ledgerAccounts.id, o.accountId));
  if (!acc) return null;
  const sign = debitNormal(acc) ? 1 : -1;
  const before = (await totals({ currency: o.currency, to: new Date(+day(o.from) - 86_400_000).toISOString().slice(0, 10) })).get(acc.id) ?? { debit: 0, credit: 0 };
  const opening = sign * (before.debit - before.credit);
  const w: SQL[] = [eq(s.journalLines.accountId, acc.id), eq(s.journalEntries.currency, o.currency), gte(s.journalEntries.entryDate, day(o.from)), lt(s.journalEntries.entryDate, next(o.to))];
  const rows = await db.select({ line: s.journalLines, entry: s.journalEntries }).from(s.journalLines).innerJoin(s.journalEntries, eq(s.journalEntries.id, s.journalLines.entryId)).where(and(...w)).orderBy(asc(s.journalEntries.entryDate), asc(s.journalEntries.number));
  let bal = opening;
  const all = rows.map((r) => { bal += sign * (cents(r.line.debit) - cents(r.line.credit)); return { date: r.entry.entryDate, number: r.entry.number, entryId: r.entry.id, sourceType: r.entry.sourceType, ref: r.entry.sourceRef, description: r.entry.description, debit: cents(r.line.debit), credit: cents(r.line.credit), balance: bal }; });
  const shown = o.sourceType ? all.filter((r) => r.sourceType === o.sourceType) : all; // the running balance always counts every line
  return { account: acc, opening, rows: shown, debit: all.reduce((n, r) => n + r.debit, 0), credit: all.reduce((n, r) => n + r.credit, 0), closing: bal };
}

export async function journal(o: { currency?: string | null; from: string; to: string; sourceType?: string | null; q?: string | null; limit?: number }) {
  const w: SQL[] = [gte(s.journalEntries.entryDate, day(o.from)), lt(s.journalEntries.entryDate, next(o.to))];
  if (o.currency) w.push(eq(s.journalEntries.currency, o.currency));
  if (o.sourceType) w.push(eq(s.journalEntries.sourceType, o.sourceType));
  if (o.q) w.push(sql`(${s.journalEntries.number} like ${`%${o.q}%`} or ${s.journalEntries.description} like ${`%${o.q}%`} or ${s.journalEntries.sourceRef} like ${`%${o.q}%`})`);
  return db.query.journalEntries.findMany({ where: and(...w), orderBy: [asc(s.journalEntries.entryDate), asc(s.journalEntries.number)], limit: o.limit ?? 1000,
    with: { lines: { orderBy: [desc(s.journalLines.debit)], with: { account: { columns: { code: true, name: true } } } }, recordedBy: { columns: { name: true, employeeNumber: true } }, client: { columns: { name: true } }, application: { columns: { reference: true } } } });
}

/** Overview: income, expenses and money movements from the books, plus balances still open in the operations. */
export async function financialSummary(currency: string, from: string, to: string) {
  const [is, entries, invoices, refundsOpen, commissions] = await Promise.all([
    incomeStatement(currency, from, to),
    db.select({ type: s.journalEntries.sourceType, n: sql<number>`count(distinct ${s.journalEntries.id})`, amount: sql<string>`coalesce(sum(${s.journalLines.debit}),0)` }).from(s.journalEntries)
      .innerJoin(s.journalLines, eq(s.journalLines.entryId, s.journalEntries.id))
      .where(and(eq(s.journalEntries.currency, currency), gte(s.journalEntries.entryDate, day(from)), lt(s.journalEntries.entryDate, next(to)))).groupBy(s.journalEntries.sourceType),
    db.query.invoices.findMany({ where: and(eq(s.invoices.currency, currency), inArray(s.invoices.status, ["ISSUED", "PARTIALLY_PAID"])), columns: { amount: true }, with: { payments: { columns: { amount: true } } } }),
    db.select({ amount: s.refundRequests.finalAmount, paid: s.refundRequests.paymentSchedule }).from(s.refundRequests).where(and(eq(s.refundRequests.currency, currency), inArray(s.refundRequests.state, ["APPROVED_FOR_PAYMENT", "PROCESSING"]))),
    currency === "RWF" ? db.select({ amount: s.commissions.amount, paid: s.commissions.paidAmount, status: s.commissions.status }).from(s.commissions).where(inArray(s.commissions.status, ["EARNED", "APPROVED", "PARTIALLY_PAID", "ADJUSTED"])) : Promise.resolve([]),
  ]);
  const moves = Object.fromEntries(entries.map((e) => [e.type, { count: e.n, amount: cents(e.amount) }]));
  const receivable = invoices.reduce((n, i) => n + cents(i.amount) - i.payments.reduce((m, p) => m + cents(p.amount), 0), 0);
  const refundsDue = refundsOpen.reduce((n, r) => n + cents(r.amount) - (r.paid ?? []).filter((p) => p.paidAt).reduce((m, p) => m + cents(p.amount), 0), 0);
  const commissionsDue = commissions.reduce((n, c) => n + cents(c.amount) - cents(c.paid), 0);
  return { ...is, moves, receivable, refundsDue, commissionsDue };
}

/** Compliance and audit: every entry with its source and who posted it, adjustments with initiator and approver. */
export async function auditTrail(from: string, to: string) {
  const [entries, adjustments, recs, activity] = await Promise.all([
    journal({ from, to, limit: 2000 }),
    db.query.accountingAdjustments.findMany({ where: and(gte(s.accountingAdjustments.createdAt, day(from)), lt(s.accountingAdjustments.createdAt, next(to))), orderBy: [desc(s.accountingAdjustments.createdAt)], with: { initiatedBy: { columns: { name: true, employeeNumber: true } }, decidedBy: { columns: { name: true, employeeNumber: true } }, journalEntry: { columns: { number: true } }, relatedEntry: { columns: { number: true } } } }),
    db.query.reconciliations.findMany({ where: and(gte(s.reconciliations.createdAt, day(from)), lt(s.reconciliations.createdAt, next(to))), orderBy: [desc(s.reconciliations.createdAt)], with: { account: { columns: { code: true, name: true } }, createdBy: { columns: { name: true } } } }),
    db.query.activities.findMany({ where: and(sql`(${s.activities.action} like 'accounting.%' or ${s.activities.action} like 'employee_card.%')`, gte(s.activities.createdAt, day(from)), lt(s.activities.createdAt, next(to))), orderBy: [desc(s.activities.createdAt)], limit: 500, with: { actor: { columns: { name: true } } } }),
  ]);
  return { entries, adjustments, recs, activity };
}

export { SOURCE_LABEL };

/** Reads ?from&to&currency (defaults: this month, the first currency in the books). */
export async function periodOf(sp: { from?: string; to?: string; currency?: string }) {
  const list = await currencies();
  const to = validDate(sp.to) ?? kigaliToday();
  const from = validDate(sp.from) ?? `${to.slice(0, 8)}01`;
  const currency = sp.currency && list.includes(sp.currency) ? sp.currency : list.includes("RWF") ? "RWF" : list[0];
  return { from: from > to ? to : from, to, currency, currencies: list };
}

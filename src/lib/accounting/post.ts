// Posting to the books (double entry). Every journal entry comes from a verified business event — an approved
// client payment, a refund payout, a commission payment, a recorded expense — or from an approved adjustment.
// One entry per source (unique index), so processing an event twice never posts twice. The database refuses
// unbalanced entries and any change to posted ones. No "server-only" import: the build-time sync script uses it too.
import { and, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import * as s from "../../db/schema";

type Db = NodePgDatabase<typeof s>;
export type X = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];
type Line = { code?: string; accountId?: string; debit?: number; credit?: number; memo?: string }; // amounts in cents

export const SOURCE_LABEL: Record<string, string> = { CLIENT_PAYMENT: "Client payment", REFUND_PAYOUT: "Refund payout", COMMISSION_PAYMENT: "Commission payment", EXPENSE: "Expense", ADJUSTMENT: "Adjustment" };
export const METHOD_ACCOUNT: Record<string, string> = { CASH: "1000", BANK_TRANSFER: "1010", MOBILE_MONEY: "1020", CARD: "1030", LOAN: "1150" };
export const SERVICE_ACCOUNT: Record<string, string> = { WORK: "4000", STUDY: "4010", VISA: "4020" };
const c2 = (c: number) => (c / 100).toFixed(2);
const cents = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);

async function nextNumber(x: X, prefix: string, date: Date) {
  const key = `${prefix}-${date.getFullYear()}`;
  const r = await x.execute<{ value: number }>(sql`insert into counters (key, value) values (${key}, 1) on conflict (key) do update set value = counters.value + 1 returning value`);
  return `${prefix}-${date.getFullYear()}-${String(Number(r.rows[0].value)).padStart(4, "0")}`;
}

async function accountIds(x: X, codes: string[]) {
  const rows = codes.length ? await x.select({ id: s.ledgerAccounts.id, code: s.ledgerAccounts.code }).from(s.ledgerAccounts).where(inArray(s.ledgerAccounts.code, codes)) : [];
  return new Map(rows.map((r) => [r.code, r.id]));
}

/** Posts one balanced entry for a source, or returns the existing one (never a second). */
export async function postEntry(x: X, e: {
  sourceType: string; sourceId: string; sourceRef?: string | null; date: Date; description: string; currency: string; lines: Line[];
  applicationId?: string | null; clientId?: string | null; invoiceId?: string | null; recordedById?: string | null; process: string; reversesId?: string | null;
}) {
  const [existing] = await x.select({ id: s.journalEntries.id, number: s.journalEntries.number }).from(s.journalEntries).where(and(eq(s.journalEntries.sourceType, e.sourceType), eq(s.journalEntries.sourceId, e.sourceId))).limit(1);
  if (existing) return { ...existing, created: false };
  const lines = e.lines.filter((l) => (l.debit ?? 0) > 0 || (l.credit ?? 0) > 0);
  const dr = lines.reduce((n, l) => n + (l.debit ?? 0), 0), cr = lines.reduce((n, l) => n + (l.credit ?? 0), 0);
  if (lines.length < 2 || dr !== cr || dr <= 0) throw new Error(`Unbalanced entry for ${e.sourceType} ${e.sourceId}`);
  const ids = await accountIds(x, lines.filter((l) => l.code).map((l) => l.code!));
  const number = await nextNumber(x, "JE", e.date);
  const [je] = await x.insert(s.journalEntries).values({
    number, entryDate: e.date, description: e.description.slice(0, 500), currency: e.currency, sourceType: e.sourceType, sourceId: e.sourceId, sourceRef: e.sourceRef ?? null,
    applicationId: e.applicationId ?? null, clientId: e.clientId ?? null, invoiceId: e.invoiceId ?? null, recordedById: e.recordedById ?? null, process: e.process, reversesId: e.reversesId ?? null,
  }).onConflictDoNothing().returning({ id: s.journalEntries.id, number: s.journalEntries.number });
  if (!je) return null; // posted concurrently by another request
  await x.insert(s.journalLines).values(lines.map((l) => {
    const accountId = l.accountId ?? ids.get(l.code!);
    if (!accountId) throw new Error(`Unknown account ${l.code}`);
    return { entryId: je.id, accountId, debit: c2(l.debit ?? 0), credit: c2(l.credit ?? 0), memo: l.memo ?? null };
  }));
  return { ...je, created: true };
}

/** An approved client payment: cash/bank/mobile money (or the loan partner) up, service fee income up. */
export async function postClientPayment(x: X, paymentId: string) {
  const [p] = await x.select({ p: s.payments, inv: s.invoices, app: s.applications }).from(s.payments)
    .innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).innerJoin(s.applications, eq(s.applications.id, s.invoices.applicationId)).where(eq(s.payments.id, paymentId));
  if (!p) return null;
  const asset = p.p.loanFunded ? "1150" : METHOD_ACCOUNT[p.p.method] ?? "1010";
  const amount = cents(p.p.amount);
  return postEntry(x, {
    sourceType: "CLIENT_PAYMENT", sourceId: p.p.id, sourceRef: p.p.receiptNumber, date: p.p.paidAt, currency: p.inv.currency,
    description: `Client payment ${p.p.receiptNumber} for ${p.inv.number} (${p.app.reference}), reference ${p.p.reference}`,
    lines: [{ code: asset, debit: amount, memo: p.p.reference }, { code: SERVICE_ACCOUNT[p.app.service] ?? "4100", credit: amount, memo: p.inv.number }],
    applicationId: p.app.id, clientId: p.app.clientId, invoiceId: p.inv.id, recordedById: p.p.recordedById,
    process: p.p.historical ? "Earlier payment validated by Finance" : "Client payment approved by Finance",
  });
}

/** One paid part of an approved refund: refunds (contra-income) up, the account it was paid from down. */
export async function postRefundPayout(x: X, refundId: string, part: number) {
  const [r] = await x.select().from(s.refundRequests).where(eq(s.refundRequests.id, refundId));
  const p = r?.paymentSchedule?.[part];
  if (!r || !p?.paidAt) return null;
  const [app] = await x.select({ reference: s.applications.reference }).from(s.applications).where(eq(s.applications.id, r.applicationId));
  const amount = cents(p.amount);
  return postEntry(x, {
    sourceType: "REFUND_PAYOUT", sourceId: `${r.id}:${part}`, sourceRef: r.reference, date: new Date(`${p.paidAt}T12:00:00+02:00`), currency: r.currency ?? "USD",
    description: `Refund ${r.reference} payment ${part + 1} of ${r.paymentSchedule!.length} (${app?.reference}), reference ${p.reference}`,
    lines: [{ code: "4900", debit: amount, memo: r.reference }, { code: METHOD_ACCOUNT[p.method ?? "BANK_TRANSFER"] ?? "1010", credit: amount, memo: p.reference }],
    applicationId: r.applicationId, clientId: r.clientId, recordedById: p.recordedById ?? r.processedById, process: "Refund payment recorded by Finance",
  });
}

/** A commission paid to a consultant: commission expense up, the account it was paid from down. */
export async function postCommissionPayment(x: X, paymentId: string) {
  const [p] = await x.select({ p: s.commissionPayments, name: s.users.name }).from(s.commissionPayments).innerJoin(s.users, eq(s.users.id, s.commissionPayments.consultantId)).where(eq(s.commissionPayments.id, paymentId));
  if (!p) return null;
  const amount = cents(p.p.amount);
  return postEntry(x, {
    sourceType: "COMMISSION_PAYMENT", sourceId: p.p.id, sourceRef: p.p.reference, date: p.p.paidOn, currency: p.p.currency,
    description: `Commission payment ${p.p.reference} to ${p.name}${p.p.paymentReference ? `, reference ${p.p.paymentReference}` : ""}`,
    lines: [{ code: "5000", debit: amount, memo: p.name }, { code: METHOD_ACCOUNT[p.p.method] ?? "1010", credit: amount, memo: p.p.paymentReference ?? undefined }],
    recordedById: p.p.recordedById, process: "Commission payment recorded by Finance",
  });
}

/** A business expense recorded by Finance. */
export async function postExpense(x: X, expenseId: string) {
  const [e] = await x.select().from(s.expenses).where(eq(s.expenses.id, expenseId));
  if (!e) return null;
  const amount = cents(e.amount);
  return postEntry(x, {
    sourceType: "EXPENSE", sourceId: e.id, sourceRef: e.reference, date: e.spentOn, currency: e.currency,
    description: `Expense ${e.reference}: ${e.description}${e.supplier ? ` (${e.supplier})` : ""}`,
    lines: [{ accountId: e.accountId, debit: amount, memo: e.supplier ?? undefined }, { accountId: e.paidFromId, credit: amount, memo: e.paymentReference ?? undefined }],
    recordedById: e.recordedById, process: "Expense recorded by Finance",
  });
}

/** An approved adjustment (correction, reconciliation difference or reversal). */
export async function postAdjustment(x: X, adjustmentId: string) {
  const [a] = await x.select().from(s.accountingAdjustments).where(eq(s.accountingAdjustments.id, adjustmentId));
  if (!a || a.status !== "APPROVED") return null;
  const je = await postEntry(x, {
    sourceType: "ADJUSTMENT", sourceId: a.id, sourceRef: a.reference, date: a.entryDate, currency: a.currency,
    description: `${a.kind === "REVERSAL" ? "Reversal" : "Adjustment"} ${a.reference}: ${a.description}`,
    lines: a.lines.map((l) => ({ accountId: l.accountId, debit: cents(l.debit), credit: cents(l.credit), memo: l.memo })),
    recordedById: a.decidedById, process: `Adjustment proposed and approved (${a.kind.toLowerCase()})`, reversesId: a.kind === "REVERSAL" ? a.relatedEntryId : null,
  });
  if (je?.created) {
    await x.update(s.accountingAdjustments).set({ journalEntryId: je.id }).where(eq(s.accountingAdjustments.id, a.id));
    if (a.kind === "REVERSAL" && a.relatedEntryId) await x.update(s.journalEntries).set({ reversedById: je.id }).where(and(eq(s.journalEntries.id, a.relatedEntryId), isNull(s.journalEntries.reversedById)));
  }
  return je;
}

/** Posts every verified event that has no entry yet (safety net and first-time backfill). Idempotent. */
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
  return n;
}

/** How many verified events have no entry (shown on the accounting dashboard; should be 0). */
export async function unpostedCount(x: X) {
  const posted = (type: string) => x.select({ id: s.journalEntries.sourceId }).from(s.journalEntries).where(eq(s.journalEntries.sourceType, type));
  const [a] = await x.select({ n: sql<number>`count(*)::int` }).from(s.payments).where(notInArray(s.payments.id, posted("CLIENT_PAYMENT")));
  const [b] = await x.select({ n: sql<number>`count(*)::int` }).from(s.commissionPayments).where(notInArray(s.commissionPayments.id, posted("COMMISSION_PAYMENT")));
  const [c] = await x.select({ n: sql<number>`count(*)::int` }).from(s.expenses).where(notInArray(s.expenses.id, posted("EXPENSE")));
  const done = new Set((await posted("REFUND_PAYOUT")).map((r) => r.id));
  const refunds = await x.select({ id: s.refundRequests.id, sched: s.refundRequests.paymentSchedule }).from(s.refundRequests).where(eq(s.refundRequests.kind, "REFUND"));
  const d = refunds.reduce((n, r) => n + (r.sched ?? []).filter((p, i) => p.paidAt && !done.has(`${r.id}:${i}`)).length, 0);
  return a.n + b.n + c.n + d;
}

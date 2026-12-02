import "server-only";
import { postClientPayment } from "./accounting/post";
import { snapshot, type Snapshot } from "./fx";
import { amountText, convert, rateText, toRwf } from "./fx-calc";
import { eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { logActivity, notify } from "./activity";
import { nextRef } from "./refs";
import { PAYMENT_METHOD_LABEL, fromCents, statusAfterPayments } from "./finance";
import { money } from "./format";
import { autoAdvance } from "./progress";
import { commissionOnPayment } from "./commissions";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Method = "CASH" | "BANK_TRANSFER" | "MOBILE_MONEY" | "CARD" | "LOAN";

/**
 * Finance approves money against an invoice: one locked transaction that blocks overpayment and duplicate
 * references, issues the receipt, updates the invoice, notifies, and moves the application on if it was waiting.
 */
export async function approvePaymentTx(tx: Tx, p: {
  invoiceId: string; cents: number; method: Method; reference: string; paidAt: Date; note?: string | null;
  loanFunded?: boolean; loanProvider?: string | null; actor: { id: string; name: string };
  /** Only the loan approval flow may record a LOAN payment. */ viaLoanApproval?: boolean;
  /** A payment made before the platform, validated by Finance. */ historical?: boolean;
  /**
   * What was actually paid, if not the invoice currency (or to use rates the client locked when submitting).
   * Without it, "cents" is in the invoice currency.
   */ paid?: { cents: number; currency: string; rateId?: string | null; invoiceRateId?: string | null };
  /** The moment whose exchange rates apply (default: now, when Finance confirms). */ rateAt?: Date;
  /**
   * Rates Finance decided for this payment (the recorded rates for its date, or ones Finance set with a reason when
   * none were recorded), and the amount it counts for on this invoice when one payment is spread over instalments.
   */ fixed?: { rate: string; invoiceRate: string; note?: string | null; invoiceCents?: number };
}) {
  if ((p.method === "LOAN" || p.loanFunded) && !p.viaLoanApproval) throw Object.assign(new Error("loan"), { code: "LOAN" });
  const [inv] = await tx.select().from(s.invoices).where(eq(s.invoices.id, p.invoiceId)).for("update");
  if (!inv || inv.status === "VOID") throw Object.assign(new Error("void"), { code: "VOID" });
  const [app] = await tx.select().from(s.applications).where(eq(s.applications.id, inv.applicationId));
  if (app?.status === "ON_HOLD") throw Object.assign(new Error("hold"), { code: "HOLD" });
  // Exchange rates: the paid amount keeps its currency; its RWF value (for the books) and what it counts for on
  // the invoice come from the rate in effect when the payment is confirmed (or the rate the client locked).
  const fx = p.fixed ? fixedSnapshot(p.paid?.cents ?? p.cents, p.paid?.currency ?? inv.currency, inv.currency, p.fixed)
    : await snapshot(tx, { cents: p.paid?.cents ?? p.cents, currency: p.paid?.currency ?? inv.currency, invoiceCurrency: inv.currency, at: p.rateAt ?? new Date(), rateId: p.paid?.rateId, invoiceRateId: p.paid?.invoiceRateId });
  if ("missing" in fx) throw Object.assign(new Error("norate"), { code: "NORATE", currency: fx.missing });
  p = { ...p, cents: fx.invoiceCents };
  const already = await tx.select({ amount: s.payments.amount }).from(s.payments).where(eq(s.payments.invoiceId, inv.id));
  const before = already.reduce((n, x) => n + Math.round(Number(x.amount) * 100), 0);
  if (before + p.cents > Math.round(Number(inv.amount) * 100)) throw Object.assign(new Error("overpay"), { code: "OVERPAY" });
  const [dupe] = await tx.select({ id: s.payments.id }).from(s.payments).where(eq(s.payments.reference, p.reference)).limit(1);
  if (dupe) throw Object.assign(new Error("dupe"), { code: "23505" });
  const receiptNumber = await nextRef(tx, "RC");
  const [row] = await tx.insert(s.payments).values({ invoiceId: inv.id, amount: fromCents(p.cents), method: p.method, reference: p.reference, receiptNumber, paidAt: p.paidAt, note: p.note || null, loanFunded: !!p.loanFunded, loanProvider: p.loanFunded ? p.loanProvider ?? null : null, historical: !!p.historical, recordedById: p.actor.id,
    originalAmount: fromCents(fx.originalCents), originalCurrency: fx.originalCurrency, exchangeRate: fx.rate.rate, rateId: fx.rate.id, rwfAmount: fromCents(fx.rwfCents), invoiceRate: fx.invoiceRate.rate, rateAppliedAt: p.rateAt ?? new Date(), rateNote: p.fixed?.note ?? null }).returning();
  // The verified payment goes into the books in the same transaction (one journal entry, never two).
  await postClientPayment(tx, row.id);
  const status = statusAfterPayments(inv.status, Math.round(Number(inv.amount) * 100), before + p.cents);
  await tx.update(s.invoices).set({ status }).where(eq(s.invoices.id, inv.id));
  await logActivity(tx, { actorId: p.actor.id, action: "payment.approved", entityType: "payment", entityId: row.id, applicationId: inv.applicationId,
    summary: `${p.actor.name} approved ${money(row.amount, inv.currency)}${fx.originalCurrency !== inv.currency ? ` (paid ${amountText(fx.originalCents, fx.originalCurrency)})` : ""}${fx.originalCurrency !== "RWF" ? ` = ${amountText(fx.rwfCents, "RWF")} at ${rateText(fx.originalCurrency, fx.rate.rate)}` : ""} (${PAYMENT_METHOD_LABEL[p.method]}${p.loanFunded ? `, loan: ${p.loanProvider}` : ""}, ${p.reference}) on ${inv.number}; receipt ${receiptNumber}`, changes: { invoiceStatus: [inv.status, status] } });
  await notify(tx, { userId: app.clientId, title: "Payment approved", body: `${money(row.amount, inv.currency)} for ${inv.number}. Receipt ${receiptNumber}.`, link: `/billing/receipts/${row.id}` });
  if (app.consultantId) await notify(tx, { userId: app.consultantId, title: "Client payment approved", body: `${app.reference}: ${inv.number} is now ${status === "PAID" ? "paid in full" : "partly paid"}.`, link: `/staff/applications/${app.id}` });
  // Approving the payment that settles the first instalment earns the consultant's commission (once).
  await commissionOnPayment(tx, { applicationId: app.id, invoiceId: inv.id, paymentId: row.id, actorId: p.actor.id });
  await autoAdvance(tx, app.id, p.actor.id);
  return { payment: row, invoice: inv, app };
}

/** A snapshot from rates Finance decided (no rate lookup). */
function fixedSnapshot(cents: number, currency: string, invoiceCurrency: string, f: { rate: string; invoiceRate: string; invoiceCents?: number }): Snapshot {
  const rate = { id: null, currency, rate: f.rate, effectiveFrom: null }, invoiceRate = { id: null, currency: invoiceCurrency, rate: currency === invoiceCurrency ? f.rate : f.invoiceRate, effectiveFrom: null };
  return { originalCents: cents, originalCurrency: currency, rate, rwfCents: toRwf(cents, f.rate), invoiceRate, invoiceCents: f.invoiceCents ?? (currency === invoiceCurrency ? cents : convert(cents, f.rate, invoiceRate.rate)) };
}

/** Human message for the errors approvePaymentTx throws; null for anything unexpected. */
export function paymentError(e: unknown, reference: string) {
  const code = (e as { code?: string }).code ?? (e as { cause?: { code?: string } }).cause?.code;
  if (code === "OVERPAY") return "That is more than the balance still due on this invoice. Reload the page and check.";
  if (code === "VOID") return "This invoice is void.";
  if (code === "HOLD") return "Refund Request Pending Review – Application Processing Temporarily Suspended. Payments can't be approved until Finance or an administrator decides on the refund request.";
  if (code === "NORATE") return `There's no ${(e as { currency?: string }).currency ?? ""} exchange rate in effect for this payment's date. Finance or an administrator must set it under Accounting → Exchange rates first.`;
  if (code === "LOAN") return "Loan-based payments are approved under Loan requests, only for an eligible third instalment.";
  if (code === "23505") return `Reference ${reference} has already been recorded. Check you are not entering the same payment twice.`;
  return null;
}

export const lockInvoice = (tx: Tx, id: string) => tx.execute(sql`select id from invoices where id = ${id} for update`);

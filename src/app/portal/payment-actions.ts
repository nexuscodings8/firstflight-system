"use server";
// A client reports a payment they made (bank, mobile money, cash at the office, or a loan), with proof.
// Nothing counts as paid until Finance approves it.
import { revalidatePath } from "next/cache";
import { snapshot } from "@/lib/fx";
import { amountText, rateText } from "@/lib/fx-calc";
import { closedWhy } from "@/lib/app-status";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity, notify } from "@/lib/activity";
import { balanceOf, fromCents, normaliseRef, parseAmount } from "@/lib/finance";
import { money } from "@/lib/format";
import { isErr, storeUpload } from "@/lib/upload";

export type PayState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 300) => String(fd.get(k) ?? "").trim().slice(0, n);
const METHODS = ["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "CARD"] as const;

export async function submitPayment(_: PayState, fd: FormData): Promise<PayState> {
  const user = await requireUser(["CLIENT"]);
  const inv = await db.query.invoices.findFirst({ where: eq(s.invoices.id, str(fd, "invoiceId", 64)), with: { payments: true, application: true } });
  if (!inv || inv.application.clientId !== user.id) return { error: "Invoice not found." };
  if (inv.application.status === "ON_HOLD") return { error: closedWhy(inv.application.status) };
  if (inv.status === "VOID" || inv.status === "PAID") return { error: inv.status === "PAID" ? "This invoice is already paid." : "This invoice was cancelled." };
  const cents = parseAmount(str(fd, "amount", 30));
  const method = str(fd, "method", 20) as (typeof METHODS)[number];
  const reference = normaliseRef(str(fd, "reference", 80));
  const raw = str(fd, "paidAt", 10);
  const paidAt = new Date(`${raw}T12:00:00+02:00`);
  // Loan-based payment is a separate request, allowed only on the third instalment of a three-instalment schedule.
  if (fd.get("loanFunded")) return { error: "To pay with a loan, use Request loan-based payment on your third instalment, if it's eligible." };
  const loan = false;
  const loanProvider = "";
  if (cents === null) return { error: "Enter the amount you paid." };
  // Currency: the client pays in any supported currency; the rate in effect now is locked for this payment
  // (shown before they confirm) and applied when Finance approves it.
  const currency = str(fd, "currency", 3) || inv.currency;
  const [cur] = await db.select().from(s.currencies).where(and(eq(s.currencies.code, currency), eq(s.currencies.active, true)));
  if (!cur) return { error: "Choose a supported currency." };
  const fx = await snapshot(db, { cents, currency, invoiceCurrency: inv.currency, at: new Date() });
  if ("missing" in fx) return { error: `Payments in ${fx.missing} aren't possible yet: FIRST FLIGHT hasn't set the exchange rate. Choose another currency or contact Finance.` };
  const shownRate = str(fd, "shownRate", 30);
  if (shownRate && currency !== "RWF" && Number(shownRate) !== Number(fx.rate.rate)) return { error: `The exchange rate has just changed to ${rateText(currency, fx.rate.rate)}. Check the new RWF equivalent and confirm again.` };
  if (!METHODS.includes(method)) return { error: "Choose how you paid." };
  if (reference.length < 3) return { error: "Enter the transaction reference from your bank or mobile money message, or the office cash receipt number." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(+paidAt) || +paidAt > Date.now() + 86_400_000) return { error: "Enter the date you paid (not in the future)." };
  const pending = await db.select({ amount: s.paymentSubmissions.amount }).from(s.paymentSubmissions).where(and(eq(s.paymentSubmissions.invoiceId, inv.id), eq(s.paymentSubmissions.status, "PENDING"), eq(s.paymentSubmissions.source, "CLIENT")));
  const due = balanceOf(inv).due - pending.reduce((n, p) => n + Math.round(Number(p.amount) * 100), 0);
  if (fx.invoiceCents > due) return { error: due <= 0 ? "Payments covering this invoice are already waiting for Finance." : `That is more than the ${money(fromCents(due), inv.currency)} still due.` };
  const [dupPay] = await db.select({ id: s.payments.id }).from(s.payments).where(eq(s.payments.reference, reference)).limit(1);
  const [dupSub] = await db.select({ id: s.paymentSubmissions.id }).from(s.paymentSubmissions).where(and(eq(s.paymentSubmissions.reference, reference), inArray(s.paymentSubmissions.status, ["PENDING", "CORRECTION"]))).limit(1);
  if (dupPay || dupSub) return { error: "This reference has already been submitted. If you paid twice, contact Finance." };
  const proof = await storeUpload(fd.get("proof"), { required: method !== "CASH" && !loan, label: "proof of payment (screenshot, bank slip or receipt)", imagesAndPdfOnly: true });
  if (isErr(proof)) return { error: proof.error };
  const loanDoc = loan ? await storeUpload(fd.get("loanDoc"), { required: true, label: "the loan approval document" }) : null;
  if (isErr(loanDoc)) return { error: loanDoc.error };
  await db.transaction(async (tx) => {
    const [x] = await tx.insert(s.paymentSubmissions).values({
      invoiceId: inv.id, applicationId: inv.applicationId, submittedById: user.id, amount: fromCents(fx.invoiceCents), method, reference, paidAt,
      originalAmount: fromCents(cents), originalCurrency: currency, exchangeRate: fx.rate.rate, rateId: fx.rate.id, rwfAmount: fromCents(fx.rwfCents), invoiceRate: fx.invoiceRate.rate, invoiceRateId: fx.invoiceRate.id, rateLockedAt: new Date(),
      proofKey: proof?.key, proofName: proof?.name, proofMime: proof?.mime, loanFunded: loan, loanProvider: loan ? loanProvider : null,
      loanDocKey: loanDoc?.key, loanDocName: loanDoc?.name, clientNote: str(fd, "note", 500) || null,
    }).returning();
    await logActivity(tx, { actorId: user.id, action: "payment.submitted", entityType: "payment_submission", entityId: x.id, applicationId: inv.applicationId, summary: `${user.name} submitted a ${loan ? "loan-funded " : ""}payment of ${amountText(cents, currency)}${currency !== "RWF" ? ` (${rateText(currency, fx.rate.rate)} locked: ${amountText(fx.rwfCents, "RWF")})` : ""}${currency !== inv.currency ? `, counting ${money(x.amount, inv.currency)}` : ""} for ${inv.number} (${reference})` });
    await notify(tx, { role: "FINANCE", title: "Payment to verify", body: `${inv.application.reference}: ${amountText(cents, currency)}${currency !== inv.currency ? ` (= ${money(x.amount, inv.currency)})` : ""} for ${inv.number}${loan ? " (loan)" : ""}.`, link: "/staff/finance/verify" });
  });
  revalidatePath(`/portal/applications/${inv.applicationId}`); revalidatePath("/portal/payments");
  return { ok: `Payment submitted: ${amountText(cents, currency)}${currency !== "RWF" ? ` at ${rateText(currency, fx.rate.rate)} = ${amountText(fx.rwfCents, "RWF")}` : ""}. Finance will check it and send your receipt. It counts as paid once approved, at this rate.` };
}

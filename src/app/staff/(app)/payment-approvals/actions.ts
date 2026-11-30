"use server";
// Pending payment approvals (Finance and administrators): approve, reject or send back a payment a consultant
// recorded. Only an approved payment becomes official: receipts, instalment balances, the books and the visa
// payment conditions all come from it. Nobody approves a payment they recorded themselves.
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity, notify } from "@/lib/activity";
import { emailUser } from "@/lib/email";
import { nextRef } from "@/lib/refs";
import { rateAt, rateMoment } from "@/lib/fx";
import { amountText, convert, parseRate, rateText, toRwf } from "@/lib/fx-calc";
import { approvePaymentTx, paymentError } from "@/lib/payments";
import { allocate, splitOriginal } from "@/lib/payment-allocation";
import { planConfirmed, type FeePlan } from "@/lib/fees";
import { money } from "@/lib/format";

export type AState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 1000) => String(fd.get(k) ?? "").trim().slice(0, n);
const refresh = (appId: string) => { for (const p of ["/staff/payment-approvals", "/staff/record-payment", `/staff/applications/${appId}`, `/portal/applications/${appId}`, "/staff/accounting"]) revalidatePath(p); };

async function load(fd: FormData) {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const x = await db.query.paymentSubmissions.findFirst({ where: eq(s.paymentSubmissions.id, str(fd, "id", 64)), with: { application: true, submittedBy: { columns: { name: true } } } });
  if (!x || x.source !== "CONSULTANT") return { error: "Payment not found." } as const;
  if (x.submittedById === user.id) return { error: "You recorded this payment, so someone else must review it." } as const;
  if (x.status !== "PENDING") return { error: "This payment has already been reviewed." } as const;
  return { user, x };
}

/** Rejects a payment (kept in the history with the reason); the consultant may record a corrected one. */
export async function rejectEntry(_: AState, fd: FormData): Promise<AState> {
  const r = await load(fd);
  if ("error" in r) return { error: r.error };
  const { user, x } = r;
  const reason = str(fd, "reason", 1000);
  if (reason.length < 5) return { error: "Give the reason for rejecting it." };
  await db.transaction(async (tx) => {
    await tx.update(s.paymentSubmissions).set({ status: "REJECTED", rejectionReason: reason, reviewedById: user.id, reviewedAt: new Date(), history: [...x.history, { at: new Date().toISOString(), by: user.name, action: "rejected", note: reason }] }).where(eq(s.paymentSubmissions.id, x.id));
    await logActivity(tx, { actorId: user.id, action: "payment_entry.rejected", entityType: "payment_submission", entityId: x.id, applicationId: x.applicationId, summary: `${user.name} rejected payment ${x.submissionRef} on ${x.application.reference} (${amountText(Math.round(Number(x.originalAmount) * 100), x.originalCurrency ?? "")}): ${reason}`, changes: { status: ["PENDING", "REJECTED"] } });
    await notify(tx, { userId: x.submittedById, title: "Payment rejected", body: `${x.submissionRef} (${x.application.reference}): ${reason}`, link: `/staff/record-payment?show=${x.id}`, section: "payments", applicationId: x.applicationId });
  });
  refresh(x.applicationId);
  return { ok: `${x.submissionRef} rejected. The consultant has been told why.` };
}

/** Sends a payment back to the consultant for more evidence or corrected details. It stays unapproved. */
export async function requestEntryCorrection(_: AState, fd: FormData): Promise<AState> {
  const r = await load(fd);
  if ("error" in r) return { error: r.error };
  const { user, x } = r;
  const note = str(fd, "note", 1000);
  if (note.length < 5) return { error: "Say what needs correcting or what evidence is missing." };
  await db.transaction(async (tx) => {
    await tx.update(s.paymentSubmissions).set({ status: "CORRECTION", correctionNote: note, reviewedById: user.id, reviewedAt: new Date(), history: [...x.history, { at: new Date().toISOString(), by: user.name, action: "correction requested", note }] }).where(eq(s.paymentSubmissions.id, x.id));
    await logActivity(tx, { actorId: user.id, action: "payment_entry.correction", entityType: "payment_submission", entityId: x.id, applicationId: x.applicationId, summary: `${user.name} asked for a correction of payment ${x.submissionRef} on ${x.application.reference}: ${note}`, changes: { status: ["PENDING", "CORRECTION"] } });
    await notify(tx, { userId: x.submittedById, title: "Payment correction requested", body: `${x.submissionRef} (${x.application.reference}): ${note}`, link: `/staff/record-payment?edit=${x.id}`, section: "payments", applicationId: x.applicationId });
  });
  refresh(x.applicationId);
  return { ok: `${x.submissionRef} sent back to the consultant for correction.` };
}

/**
 * Approves a payment: the rate in effect on the payment date (or one Finance sets, with the reason, when none was
 * recorded), then the money is counted on the chosen instalment; anything above that instalment's balance goes on
 * to the next unpaid ones. Receipts, invoices, the books and notifications follow. All in one transaction.
 */
export async function approveEntry(_: AState, fd: FormData): Promise<AState> {
  const r = await load(fd);
  if ("error" in r) return { error: r.error };
  const { user, x } = r;
  const app = x.application;
  const plan = app.feePlan as FeePlan | null;
  if (!plan || !planConfirmed(plan)) return { error: "Confirm this client's instalment schedule first (on the application), then approve." };
  const start = Number(str(fd, "instalment", 3) || (x.instalmentIndex ?? 0));
  if (!plan.installments[start]) return { error: "Choose the instalment the payment belongs to." };
  const currency = x.originalCurrency ?? plan.currency, orig = Math.round(Number(x.originalAmount ?? x.amount) * 100);
  // Exchange rates: the recorded rate for the payment date; Finance may set one (with a reason) only when needed or to override.
  const moment = rateMoment(x.paidAt);
  const [recPaid, recInv] = await Promise.all([rateAt(db, currency, moment), rateAt(db, plan.currency, moment)]);
  const manual = parseRate(str(fd, "manualRate", 30)), manualInv = parseRate(str(fd, "manualInvoiceRate", 30)), why = str(fd, "rateNote", 500);
  if ((str(fd, "manualRate", 30) && !manual) || (str(fd, "manualInvoiceRate", 30) && !manualInv)) return { error: "Enter rates as RWF for 1 unit, e.g. 1450 or 1450.25." };
  if ((manual || manualInv) && why.length < 10) return { error: "Explain where the rate you entered comes from (e.g. bank statement of the payment date)." };
  const rate = manual ?? recPaid?.rate, invRate = currency === plan.currency ? rate : manualInv ?? recInv?.rate;
  if (!rate) return { error: `There's no ${currency} rate recorded for ${x.paidAt.toLocaleDateString("en-GB")}. Enter the rate for that date and explain where it comes from; today's rate is never used for an older payment.` };
  if (!invRate) return { error: `There's no ${plan.currency} rate recorded for ${x.paidAt.toLocaleDateString("en-GB")}. Enter it and explain where it comes from.` };
  const total = currency === plan.currency ? orig : convert(orig, rate, invRate);
  let summary = "";
  try {
    await db.transaction(async (tx) => {
      const [cur] = await tx.select({ status: s.paymentSubmissions.status }).from(s.paymentSubmissions).where(eq(s.paymentSubmissions.id, x.id)).for("update");
      if (cur.status !== "PENDING") throw Object.assign(new Error("decided"), { code: "DECIDED" });
      await tx.select({ id: s.applications.id }).from(s.applications).where(eq(s.applications.id, app.id)).for("update");
      const [fresh] = await tx.select({ feePlan: s.applications.feePlan }).from(s.applications).where(eq(s.applications.id, app.id));
      const p2 = fresh.feePlan as FeePlan;
      // What's still due on each instalment (approved payments only).
      const balances = [];
      for (const [i, row] of p2.installments.entries()) {
        let paid = 0;
        if (row.invoiceId) for (const p of await tx.select({ amount: s.payments.amount }).from(s.payments).where(eq(s.payments.invoiceId, row.invoiceId))) paid += Math.round(Number(p.amount) * 100);
        balances.push({ index: i, due: Math.round(Number(row.amount) * 100) - paid });
      }
      const { parts, left } = allocate(total, balances, start);
      if (left > 0) throw Object.assign(new Error("over"), { code: "OVERFEE", left });
      if (!parts.length) throw Object.assign(new Error("paid"), { code: "NOTHING_DUE" });
      const origParts = splitOriginal(orig, parts.map((p) => p.cents));
      const receipts: string[] = [];
      let firstPayment: string | null = null;
      for (const [k, part] of parts.entries()) {
        const row = p2.installments[part.index];
        if (!row.invoiceId) {
          // Not invoiced yet (not yet payable, an older service, or paid before the platform): it gets its invoice now.
          const number = await nextRef(tx, "INV");
          const n = p2.installments.length;
          const [inv] = await tx.insert(s.invoices).values({ number, applicationId: app.id, description: `${n > 1 ? `Instalment ${part.index + 1} of ${n}: ` : ""}${row.label}${row.historical ? " (paid before the platform)" : ""}`, amount: row.amount, currency: p2.currency, dueDate: x.paidAt, status: "ISSUED", createdById: user.id }).returning({ id: s.invoices.id });
          Object.assign(row, { invoiceId: inv.id, invoiceNumber: number, dueDate: x.paidAt.toISOString(), activatedAt: new Date().toISOString() });
          await tx.update(s.applications).set({ feePlan: p2 }).where(eq(s.applications.id, app.id));
        }
        const res = await approvePaymentTx(tx, {
          invoiceId: row.invoiceId!, cents: part.cents, method: x.method, reference: parts.length > 1 ? `${x.reference}-${k + 1}` : x.reference, paidAt: x.paidAt,
          note: `Recorded by ${x.submittedBy.name} (${x.submissionRef}); approved by ${user.name}${x.consultantNote ? `. ${x.consultantNote}` : ""}`.slice(0, 1000), actor: user, historical: !!row.historical,
          paid: { cents: origParts[k], currency }, fixed: { rate, invoiceRate: invRate, invoiceCents: part.cents, note: manual || manualInv ? `Rate set by ${user.name}: ${why}` : null },
        });
        receipts.push(res.payment.receiptNumber);
        firstPayment ??= res.payment.id;
      }
      const rwf = toRwf(orig, rate);
      summary = `${amountText(orig, currency)}${currency !== "RWF" ? ` at ${rateText(currency, rate)}` : ""} = ${amountText(rwf, "RWF")}; counted ${parts.map((p) => `${money((p.cents / 100).toFixed(2), p2.currency)} on instalment ${p.index + 1}`).join(", ")}; receipt${receipts.length > 1 ? "s" : ""} ${receipts.join(", ")}`;
      await tx.update(s.paymentSubmissions).set({ status: "APPROVED", reviewedById: user.id, reviewedAt: new Date(), paymentId: firstPayment, exchangeRate: rate, invoiceRate: invRate, rwfAmount: (rwf / 100).toFixed(2), rateNote: manual || manualInv ? why : null, instalmentIndex: start,
        history: [...x.history, { at: new Date().toISOString(), by: user.name, action: "approved", note: summary }] }).where(eq(s.paymentSubmissions.id, x.id));
      await logActivity(tx, { actorId: user.id, action: "payment_entry.approved", entityType: "payment_submission", entityId: x.id, applicationId: app.id, summary: `${user.name} approved payment ${x.submissionRef} recorded by ${x.submittedBy.name} on ${app.reference}: ${summary}${manual || manualInv ? `. Rate set by Finance: ${why}` : ""}`, changes: { status: ["PENDING", "APPROVED"] } });
      await notify(tx, { userId: x.submittedById, title: "Payment approved", body: `${x.submissionRef} (${app.reference}): ${summary}.`, link: `/staff/applications/${app.id}`, section: "payments", applicationId: app.id });
    });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "DECIDED") return { error: "This payment has already been reviewed." };
    if (code === "OVERFEE") return { error: `This is ${money((((e as { left: number }).left) / 100).toFixed(2), plan.currency)} more than everything still due on the schedule from instalment ${start + 1}. Request a correction, or change the schedule first.` };
    if (code === "NOTHING_DUE") return { error: "Nothing is due on this instalment or the ones after it. Choose another instalment or request a correction." };
    const msg = paymentError(e, x.reference);
    if (msg) return { error: msg };
    throw e;
  }
  await emailUser(app.clientId, `Payment approved (${app.reference})`, `Finance approved your payment recorded by your consultant: ${summary}.`, `/portal/applications/${app.id}#invoices`);
  refresh(app.id);
  return { ok: `${x.submissionRef} approved: ${summary}.` };
}

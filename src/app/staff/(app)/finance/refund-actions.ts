"use server";
// Refunds (controlled process, Finance/Admin): initial review → (accepted) client's signed form → final review with
// deductions and payment schedule → payment processing → completed with a refund confirmation. Reapplications keep
// their flow (consultant → Finance → admin). Also consultant/admin decisions on client change requests.
// Each step checks the role and re-checks the current state under a row lock.
import { revalidatePath } from "next/cache";
import { postRefundPayout } from "@/lib/accounting/post";
import { rateAt, rateMoment } from "@/lib/fx";
import { amountText, rateText, toRwf } from "@/lib/fx-calc";
import { and, eq, ne } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { canWorkOnCase } from "@/lib/permissions";
import { logActivity, notify } from "@/lib/activity";
import { emailUser } from "@/lib/email";
import { normaliseRef } from "@/lib/finance";
import { money } from "@/lib/format";
import { createRefundRequest } from "@/lib/refund-create";
import { isErr, storeUpload } from "@/lib/upload";
import { nextRef } from "@/lib/refs";
import { flagCommissionForReview } from "@/lib/commissions";
import { applyDeductions, mainCurrency, refundableTotal, toMoney, validateSchedule } from "@/lib/refund-calc";

export type DecState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 1000) => String(fd.get(k) ?? "").trim().slice(0, n);

async function loadRefund(fd: FormData) {
  return db.query.refundRequests.findFirst({ where: eq(s.refundRequests.id, str(fd, "refundId", 64)), with: { application: true, invoice: { columns: { number: true } } } });
}
const refresh = (appId: string) => { for (const p of ["/staff/refunds", "/portal/refunds", `/portal/applications/${appId}`, `/staff/applications/${appId}`]) revalidatePath(p); };
type R = NonNullable<Awaited<ReturnType<typeof loadRefund>>>;
const what = (r: R) => (r.kind === "REAPPLICATION" ? "reapplication" : "refund");

/** Moves a request from one state to the next, inside a transaction that re-checks the state under a row lock. */
async function step(r: R, from: string[], set: Partial<typeof s.refundRequests.$inferInsert>, log: { actorId: string; action: string; summary: string }, after?: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<void>) {
  return db.transaction(async (tx) => {
    const [cur] = await tx.select({ state: s.refundRequests.state }).from(s.refundRequests).where(eq(s.refundRequests.id, r.id)).for("update");
    if (!from.includes(cur.state)) return false;
    await tx.update(s.refundRequests).set(set).where(eq(s.refundRequests.id, r.id));
    await logActivity(tx, { ...log, entityType: "refund", entityId: r.id, applicationId: r.applicationId });
    await after?.(tx);
    return true;
  });
}
const moved = "Someone else has already moved this request on. Refresh the page.";

/** Step 2: the assigned consultant (or an admin) reviews the case and sends it to Finance with a recommendation. */
export async function consultantReview(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["CONSULTANT", "ADMIN"]);
  const r = await loadRefund(fd);
  if (!r || r.kind !== "REAPPLICATION" || !canWorkOnCase(user, r.application)) return { error: "You can't review this request." };
  const rec = str(fd, "recommendation", 10);
  const note = str(fd, "note", 1000);
  if (rec !== "support" && rec !== "oppose") return { error: "Say whether you support the request." };
  if (note.length < 5) return { error: "Add a short note for Finance and the administrator." };
  const ok = await step(r, ["SUBMITTED"], { state: "FINANCE_REVIEW", consultantNote: `${rec === "support" ? "Supports" : "Does not support"}: ${note}`, consultantReviewedById: user.id },
    { actorId: user.id, action: "refund.consultant_reviewed", summary: `${user.name} reviewed ${r.reference} (${rec === "support" ? "supports" : "does not support"}) and sent it to Finance` },
    async (tx) => { await notify(tx, { role: "FINANCE", title: `${what(r)[0].toUpperCase() + what(r).slice(1)} request to review`, body: `${r.reference} (${r.application.reference})`, link: "/staff/refunds", section: r.kind === "REAPPLICATION" ? "reapplication" : "refunds", applicationId: r.applicationId }); await notify(tx, { userId: r.clientId, title: "Your request moved to Finance review", body: r.reference, link: "/portal/refunds", section: r.kind === "REAPPLICATION" ? "reapplication" : "refunds", applicationId: r.applicationId }); });
  if (!ok) return { error: moved };
  refresh(r.applicationId);
  return { ok: `${r.reference} sent to Finance.` };
}

/** Step 3: Finance checks what was paid and how much can be refunded, then sends it to an administrator. */
export async function financeReview(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const r = await loadRefund(fd);
  if (!r || r.kind !== "REAPPLICATION") return { error: "Request not found." };
  const note = str(fd, "note", 1000);
  if (note.length < 5) return { error: "Add a note for the administrator (what you checked)." };
  const ok = await step(r, ["FINANCE_REVIEW"], { state: "ADMIN_APPROVAL", financeNote: note, financeReviewedById: user.id },
    { actorId: user.id, action: "refund.finance_reviewed", summary: `${user.name} completed the Finance review of ${r.reference}` },
    async (tx) => { await notify(tx, { role: "ADMIN", title: "Request waiting for your approval", body: `${r.reference} (${r.application.reference})`, link: "/staff/refunds", section: r.kind === "REAPPLICATION" ? "reapplication" : "refunds", applicationId: r.applicationId }); await notify(tx, { userId: r.clientId, title: "Your request is waiting for final approval", body: r.reference, link: "/portal/refunds", section: r.kind === "REAPPLICATION" ? "reapplication" : "refunds", applicationId: r.applicationId }); });
  if (!ok) return { error: moved };
  refresh(r.applicationId);
  return { ok: `${r.reference} sent for admin approval.` };
}

/** Step 4: an administrator approves or rejects. A reapplication is carried out straight away. */
export async function adminDecision(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["ADMIN"]);
  const r = await loadRefund(fd);
  if (!r || r.kind !== "REAPPLICATION") return { error: "Request not found." };
  const approve = str(fd, "decision", 10) === "approve";
  const note = str(fd, "note", 1000);
  if (note.length < 5) return { error: approve ? "Add a note for the client." : "Tell the client why the request is rejected." };
  const mode = str(fd, "reapplyMode", 10);
  if (approve && r.kind === "REAPPLICATION" && mode !== "CONTINUE" && mode !== "NEW") return { error: "Choose how the client reapplies." };
  if (approve && r.kind === "REAPPLICATION" && mode === "CONTINUE" && r.application.status === "COMPLETED") return { error: "This application is completed: approve a new application instead, so its history stays as it is." };
  const state = approve ? "COMPLETED" : "REJECTED";
  const ok = await step(r, ["ADMIN_APPROVAL"], { state, status: approve ? "PAID" : "DECLINED", adminNote: note, decisionNote: note, adminDecidedById: user.id, decidedById: user.id, reapplyMode: approve && r.kind === "REAPPLICATION" ? mode : null },
    { actorId: user.id, action: approve ? "refund.approved" : "refund.rejected", summary: `${user.name} ${approve ? "approved" : "rejected"} ${what(r)} request ${r.reference}${approve && r.kind === "REAPPLICATION" ? ` (${mode === "CONTINUE" ? "continue the same application" : "start a new application"})` : ""}` },
    async (tx) => {
      if (approve && r.kind === "REAPPLICATION") {
        // A completed application stays completed (its history is kept); the client may then start a new one.
        if (r.application.status !== "COMPLETED") await tx.update(s.applications).set({ status: mode === "CONTINUE" ? "ACTIVE" : "WITHDRAWN" }).where(eq(s.applications.id, r.applicationId));
        await tx.insert(s.applicationUpdates).values({ applicationId: r.applicationId, authorId: user.id, visibility: "CLIENT", body: mode === "CONTINUE" ? `Your reapplication was approved: this application continues. ${note}` : `Your reapplication was approved: this application is closed and you can start a new one. Payments already made stay on record. ${note}` });
      }
      await notify(tx, { userId: r.clientId, title: approve ? `${what(r)[0].toUpperCase() + what(r).slice(1)} approved` : "Request rejected", body: `${r.reference}: ${note.slice(0, 140)}`, link: "/portal/refunds", section: r.kind === "REAPPLICATION" ? "reapplication" : "refunds", applicationId: r.applicationId });
    });
  if (!ok) return { error: moved };
  await emailUser(r.clientId, `${r.reference}: ${approve ? "approved" : "rejected"}`, `Your ${what(r)} request ${r.reference} was ${approve ? "approved" : "rejected"}.\n\n${note}${approve && r.kind === "REAPPLICATION" && mode === "NEW" ? "\n\nYou can now start a new application from the website." : ""}`, "/portal/refunds");
  refresh(r.applicationId);
  return { ok: `${r.reference} ${approve ? "approved" : "rejected"}.` };
}

// ---------------- controlled refund process (REFUND requests) ----------------
const refundOnly = async (fd: FormData) => { const r = await loadRefund(fd); return r && r.kind === "REFUND" ? r : null; };
const kigaliToday = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const tellClient = (r: R, title: string, body: string) => ({ userId: r.clientId, title, body, link: "/portal/refunds", section: "refunds" as const, applicationId: r.applicationId });
const tellConsultant = (r: R, title: string, body: string) => r.application.consultantId ? { userId: r.application.consultantId, title, body, link: `/staff/applications/${r.applicationId}`, section: "refunds" as const, applicationId: r.applicationId } : null;

/**
 * Initial review (Finance or an administrator). Accept: the application's remaining process is permanently
 * closed (its history is kept) and the client is asked for the signed refund form; accepting is not a payment.
 * Reject: the reason is recorded and the application goes back to where it was, at the same stage.
 */
export async function refundInitialDecision(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const r = await refundOnly(fd);
  if (!r) return { error: "Refund request not found." };
  const accept = str(fd, "decision", 10) === "accept";
  const note = str(fd, "note", 1000);
  if (!accept && note.length < 5) return { error: "Give the reason for rejecting (the client and consultant will see it)." };
  const ok = await step(r, ["PENDING_INITIAL_REVIEW"], { state: accept ? "AWAITING_FORM" : "REJECTED", initialDecisionNote: note || null, initialDecidedById: user.id, initialDecidedAt: new Date(), decidedById: user.id, decisionNote: accept ? null : note, adminNote: accept ? null : note },
    { actorId: user.id, action: accept ? "refund.accepted" : "refund.rejected_initial", summary: `${user.name} ${accept ? "accepted" : "rejected"} refund request ${r.reference} at initial review${note ? `: ${note}` : ""}` },
    async (tx) => {
      const [app] = await tx.select().from(s.applications).where(eq(s.applications.id, r.applicationId)).for("update");
      if (accept) {
        // The rest of the process is permanently disabled; nothing is deleted.
        const next = app.status === "ON_HOLD" ? "WITHDRAWN" : app.status;
        await tx.update(s.applications).set({ status: next, holdReason: null, closedReason: "REFUND_ACCEPTED" }).where(eq(s.applications.id, app.id));
        await logActivity(tx, { actorId: user.id, action: "application.closed_refund", entityType: "application", entityId: app.id, applicationId: app.id, summary: `${app.reference} closed: refund ${r.reference} accepted (the rest of the process is disabled; history kept)`, changes: { status: [app.status, next] } });
        await notify(tx, tellClient(r, "Refund request accepted", `${r.reference}: please fill in, sign and upload your refund form. Acceptance is not a payment; the amount is confirmed after the final review.`));
        const k = tellConsultant(r, "Refund accepted: application closed", `${r.reference} on ${r.application.reference} was accepted. The application's remaining process is closed.`); if (k) await notify(tx, k);
      } else {
        if (app.status === "ON_HOLD") {
          await tx.update(s.applications).set({ status: "ACTIVE", holdReason: null, heldAt: null }).where(eq(s.applications.id, app.id));
          await logActivity(tx, { actorId: user.id, action: "application.resumed", entityType: "application", entityId: app.id, applicationId: app.id, summary: `${app.reference} resumed at ${app.stage}: refund ${r.reference} rejected`, changes: { status: ["ON_HOLD", "ACTIVE"] } });
        }
        await notify(tx, tellClient(r, "Refund request rejected", `${r.reference}: ${note.slice(0, 160)} Your application continues where it was.`));
        const k = tellConsultant(r, "Refund rejected: processing resumed", `${r.reference} on ${r.application.reference} was rejected. You can continue the application.`); if (k) await notify(tx, k);
      }
    });
  if (!ok) return { error: moved };
  await emailUser(r.clientId, `Refund request ${r.reference}: ${accept ? "accepted" : "rejected"}`, accept ? `Your refund request ${r.reference} was accepted. Please open your client portal, fill in and sign the refund form, and upload it with any supporting documents. Acceptance is not a payment: the amount is confirmed after the final review.` : `Your refund request ${r.reference} was rejected.\n\n${note}\n\nYour application continues where it was.`, "/portal/refunds");
  refresh(r.applicationId);
  return { ok: accept ? `${r.reference} accepted. The client has been asked for the signed refund form.` : `${r.reference} rejected. The application is active again at the same stage.` };
}

/** Final review starts: Finance or an administrator takes the submitted form. */
export async function startFinalReview(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const r = await refundOnly(fd);
  if (!r) return { error: "Refund request not found." };
  const ok = await step(r, ["FORM_SUBMITTED"], { state: "UNDER_FINAL_REVIEW" },
    { actorId: user.id, action: "refund.final_review", summary: `${user.name} started the final review of ${r.reference}` },
    async (tx) => { await notify(tx, tellClient(r, "Refund form under final review", `${r.reference}: FIRST FLIGHT is checking your signed refund form.`)); });
  if (!ok) return { error: moved };
  refresh(r.applicationId);
  return { ok: `${r.reference} is under final review.` };
}

/**
 * Final decision on the signed form. Approve: the refundable total is recalculated from approved payments,
 * each deduction is recorded with its reason, and the payment schedule must add up to the final amount.
 * Or ask the client for corrections, or reject. The reviewer and the date are recorded.
 */
export async function refundFinalDecision(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const r = await refundOnly(fd);
  if (!r) return { error: "Refund request not found." };
  const decision = str(fd, "decision", 12);
  const note = str(fd, "note", 1000);
  if (decision !== "approve" && decision !== "correction" && decision !== "reject") return { error: "Choose approve, request corrections or reject." };
  if (decision !== "approve" && note.length < 5) return { error: decision === "correction" ? "Tell the client what to correct." : "Give the reason for rejecting." };
  const base = { formReviewNote: note || null, formReviewedById: user.id, formReviewedAt: new Date() };
  if (decision !== "approve") {
    const ok = await step(r, ["UNDER_FINAL_REVIEW"], { ...base, state: decision === "correction" ? "CORRECTION_REQUIRED" : "REJECTED", ...(decision === "reject" ? { decisionNote: note, adminNote: note, decidedById: user.id } : {}) },
      { actorId: user.id, action: decision === "correction" ? "refund.correction_requested" : "refund.rejected_final", summary: `${user.name} ${decision === "correction" ? "asked for corrections to" : "rejected"} refund form ${r.reference}: ${note}` },
      async (tx) => {
        await notify(tx, tellClient(r, decision === "correction" ? "Refund form: correction required" : "Refund rejected", `${r.reference}: ${note.slice(0, 160)}`));
        if (decision === "reject") { const k = tellConsultant(r, "Refund rejected at final review", `${r.reference} on ${r.application.reference}.`); if (k) await notify(tx, k); }
      });
    if (!ok) return { error: moved };
    await emailUser(r.clientId, `Refund ${r.reference}: ${decision === "correction" ? "correction required" : "rejected"}`, note, "/portal/refunds");
    refresh(r.applicationId);
    return { ok: decision === "correction" ? `The client has been asked to correct ${r.reference}.` : `${r.reference} rejected.` };
  }
  const rows = [0, 1, 2, 3, 4].map((i) => ({ reason: str(fd, `dReason${i}`, 300), amount: str(fd, `dAmount${i}`, 30) }));
  const sched = [0, 1, 2].map((i) => ({ amount: str(fd, `pAmount${i}`, 30), dueDate: str(fd, `pDate${i}`, 10) }));
  const result: DecState = await db.transaction(async (tx): Promise<DecState> => {
    const [st] = await tx.select({ state: s.refundRequests.state }).from(s.refundRequests).where(eq(s.refundRequests.id, r.id)).for("update");
    if (st.state !== "UNDER_FINAL_REVIEW") return { error: moved };
    // Recalculate from the database now, never from the form: approved payments minus refunds already paid.
    const pays = await tx.select({ amount: s.payments.amount, currency: s.invoices.currency }).from(s.payments).innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).where(eq(s.invoices.applicationId, r.applicationId));
    const currency = r.currency ?? mainCurrency(pays);
    const prior = await tx.select({ amount: s.refundRequests.paidAmount, currency: s.refundRequests.currency }).from(s.refundRequests).where(and(eq(s.refundRequests.applicationId, r.applicationId), eq(s.refundRequests.kind, "REFUND"), eq(s.refundRequests.state, "COMPLETED"), ne(s.refundRequests.id, r.id)));
    const paid = refundableTotal(pays, prior, currency);
    const d = applyDeductions(paid, rows);
    if ("error" in d) return d;
    const sc = validateSchedule(d.finalCents, sched, kigaliToday());
    if ("error" in sc) return sc;
    await tx.update(s.refundRequests).set({ ...base, state: "APPROVED_FOR_PAYMENT", currency, amountPaid: toMoney(paid), deductions: d.deductions, totalDeductions: toMoney(d.totalCents), finalAmount: toMoney(d.finalCents), amountApproved: toMoney(d.finalCents), paymentSchedule: sc.parts, decidedById: user.id, adminDecidedById: user.id }).where(eq(s.refundRequests.id, r.id));
    await logActivity(tx, { actorId: user.id, action: "refund.approved_for_payment", entityType: "refund", entityId: r.id, applicationId: r.applicationId,
      summary: `${user.name} approved ${r.reference} (${r.application.reference}) for payment: paid ${money(toMoney(paid), currency)}, deductions ${money(toMoney(d.totalCents), currency)}${d.deductions.length ? ` (${d.deductions.map((x) => `${x.reason}: ${x.amount}`).join("; ")})` : ""}, final ${money(toMoney(d.finalCents), currency)} in ${sc.parts.length} payment${sc.parts.length === 1 ? "" : "s"}`,
      changes: { state: ["UNDER_FINAL_REVIEW", "APPROVED_FOR_PAYMENT"], finalAmount: [null, toMoney(d.finalCents)] } });
    await notify(tx, tellClient(r, "Refund approved for payment", `${r.reference}: ${money(toMoney(d.finalCents), currency)} after deductions, planned for ${sc.parts.map((p) => p.dueDate).join(", ")}.`));
    await notify(tx, { role: "FINANCE", title: "Refund to pay", body: `${r.reference}: ${money(toMoney(d.finalCents), currency)}`, link: "/staff/refunds", section: "refunds", applicationId: r.applicationId });
    return { ok: `${r.reference} approved for payment: ${money(toMoney(d.finalCents), currency)}.` };
  });
  if (result?.ok) { await emailUser(r.clientId, `Refund ${r.reference} approved for payment`, `${result.ok.replace(`${r.reference} approved for payment: `, "Amount after deductions: ")}\nYou can see the breakdown and the payment dates in your client portal.`, "/portal/refunds"); refresh(r.applicationId); }
  return result;
}

/** Finance starts paying an approved refund. */
export async function startRefundPayment(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const r = await refundOnly(fd);
  if (!r) return { error: "Refund not found." };
  const ok = await step(r, ["APPROVED_FOR_PAYMENT"], { state: "PROCESSING", processedById: user.id },
    { actorId: user.id, action: "refund.processing", summary: `${user.name} started processing refund ${r.reference}` },
    async (tx) => { await notify(tx, tellClient(r, "Your refund is being processed", r.reference)); });
  if (!ok) return { error: moved };
  refresh(r.applicationId);
  return { ok: `${r.reference} is now being processed.` };
}

/**
 * Finance records one scheduled payment as made, with the real transfer reference. When every payment in the
 * schedule is recorded the refund is completed and a refund confirmation is issued.
 */
export async function recordRefundPayout(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const r = await refundOnly(fd);
  if (!r) return { error: "Refund not found." };
  const part = Number(str(fd, "part", 2));
  const reference = normaliseRef(str(fd, "reference", 80));
  const raw = str(fd, "paidAt", 10);
  const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null;
  const method = str(fd, "method", 20);
  if (reference.length < 3) return { error: "Enter the transfer or mobile money reference." };
  if (!paidAt || paidAt > kigaliToday()) return { error: "Enter the date paid (not in the future)." };
  if (method !== "BANK_TRANSFER" && method !== "MOBILE_MONEY" && method !== "CASH") return { error: "Choose how the refund was paid." };
  const result = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(s.refundRequests).where(eq(s.refundRequests.id, r.id)).for("update");
    if (row.state !== "PROCESSING") return { error: "Start processing the refund first, or refresh the page." };
    const parts = [...(row.paymentSchedule ?? [])];
    if (!Number.isInteger(part) || !parts[part]) return { error: "Choose the scheduled payment." };
    if (parts[part].paidAt) return { error: "That payment is already recorded." };
    const c = row.currency ?? "USD";
    // The payout's RWF value is fixed now, at the rate in effect on the day it was paid.
    const fx = await rateAt(tx, c, rateMoment(new Date(`${paidAt}T12:00:00+02:00`)));
    if (!fx) return { error: `There's no ${c} exchange rate in effect for ${paidAt}. Set it under Accounting → Exchange rates first.` };
    const rwf = toRwf(Math.round(Number(parts[part].amount) * 100), fx.rate);
    parts[part] = { ...parts[part], paidAt, reference, method, recordedById: user.id, rate: fx.rate, rwf: (rwf / 100).toFixed(2) };
    const done = parts.every((p) => p.paidAt);
    const receipt = done ? await nextRef(tx, "RR") : null;
    await tx.update(s.refundRequests).set({
      paymentSchedule: parts, processedById: user.id, payoutMethod: method,
      ...(done ? { state: "COMPLETED", status: "PAID" as const, paidAmount: row.finalAmount, paidReference: parts.map((p) => p.reference).join(", "), paidAt: new Date(`${paidAt}T12:00:00+02:00`), receiptNumber: receipt } : {}),
    }).where(eq(s.refundRequests.id, r.id));
    await postRefundPayout(tx, r.id, part); // into the books: refunds up, the paying account down
    // A refund may mean the initial payment that earned a commission no longer stands: Finance reviews it (never automatic).
    if (part === 0 && r.kind === "REFUND") await flagCommissionForReview(tx, { applicationId: r.applicationId, why: `refund ${r.reference} paid to the client` });
    await logActivity(tx, { actorId: user.id, action: done ? "refund.paid" : "refund.part_paid", entityType: "refund", entityId: r.id, applicationId: r.applicationId,
      summary: `${user.name} recorded refund payment ${part + 1} of ${parts.length} for ${r.reference}: ${money(parts[part].amount, c)} on ${paidAt} (${reference})${c !== "RWF" ? `, ${amountText(rwf, "RWF")} at ${rateText(c, fx.rate)}` : ""}${done ? `; refund completed, confirmation ${receipt}` : ""}` });
    await notify(tx, tellClient(r, done ? "Refund completed" : "Refund payment made", done ? `${r.reference}: ${money(row.finalAmount, c)} refunded. Your refund confirmation ${receipt} is ready to download.` : `${r.reference}: ${money(parts[part].amount, c)} paid on ${paidAt} (reference ${reference}).`));
    if (done) { const k = tellConsultant(r, "Refund completed", `${r.reference} on ${r.application.reference} has been paid.`); if (k) await notify(tx, k); }
    return { ok: done ? `${r.reference} completed. Refund confirmation ${receipt} issued.` : `Payment ${part + 1} recorded.`, done, receipt, amount: parts[part].amount, c };
  });
  if ("done" in result && result.done) await emailUser(r.clientId, `Refund ${r.reference} completed`, `Your refund ${r.reference} has been paid in full. Your refund confirmation ${result.receipt} is in your client portal.`, "/portal/refunds");
  refresh(r.applicationId);
  return "error" in result ? { error: result.error } : { ok: result.ok };
}

/** Staff record a paper refund form the client filled in and signed. */
export async function recordPaperRefund(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["CONSULTANT", "ADMIN", "FINANCE"]);
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, str(fd, "applicationId", 64)) });
  if (!app || !(user.role === "FINANCE" || canWorkOnCase(user, app))) return { error: "You can't work on this application." };
  if (fd.get("confirm") !== "on") return { error: "Confirm the client signed the paper form." };
  const file = await storeUpload(fd.get("form"), { required: true, label: "the signed refund form", imagesAndPdfOnly: true });
  if (isErr(file) || !file) return { error: isErr(file) ? file.error : "Attach the signed refund form." };
  const res = await createRefundRequest({ appId: app.id, fd, actor: user, source: "PAPER", file });
  refresh(app.id);
  return "ok" in res ? { ok: res.ok.replace(" You can track every step here.", " The client can track it in their portal.") } : res;
}

/** The consultant on the case (or an admin) approves or declines a change request. */
export async function decideAmendment(_: DecState, fd: FormData): Promise<DecState> {
  const user = await requireUser(["CONSULTANT", "ADMIN"]);
  const a = await db.query.amendmentRequests.findFirst({ where: eq(s.amendmentRequests.id, str(fd, "amendmentId", 64)), with: { application: true } });
  if (!a || a.source !== "CLIENT" || !canWorkOnCase(user, a.application)) return { error: "You can't decide this request." };
  if (a.status !== "REQUESTED") return { error: "This request has already been decided." };
  const approve = fd.get("decision") === "approve";
  const note = str(fd, "note", 1000);
  if (note.length < 5) return { error: approve ? "Tell the client what will happen next." : "Tell the client why." };
  await db.transaction(async (tx) => {
    await tx.update(s.amendmentRequests).set({ status: approve ? "APPROVED" : "DECLINED", decisionNote: note, decidedById: user.id, decidedAt: new Date() }).where(eq(s.amendmentRequests.id, a.id));
    await tx.insert(s.applicationUpdates).values({ applicationId: a.applicationId, authorId: user.id, body: `Your change request was ${approve ? "approved" : "declined"}. ${note}`, visibility: "CLIENT" });
    await logActivity(tx, { actorId: user.id, action: approve ? "amendment.approved" : "amendment.declined", entityType: "amendment", entityId: a.id, applicationId: a.applicationId, summary: `${user.name} ${approve ? "approved" : "declined"} a change request on ${a.application.reference}` });
    await notify(tx, { userId: a.clientId, title: approve ? "Change approved" : "Change declined", body: `${a.application.reference}: ${note.slice(0, 140)}`, link: `/portal/applications/${a.applicationId}` });
  });
  await emailUser(a.clientId, `Your change request on ${a.application.reference}`, `Your change request was ${approve ? "approved" : "declined"}.\n\n${note}`, `/portal/applications/${a.applicationId}`);
  for (const p of [`/staff/applications/${a.applicationId}`, `/portal/applications/${a.applicationId}`]) revalidatePath(p);
  return { ok: `Request ${approve ? "approved" : "declined"}; the client has been told.` };
}

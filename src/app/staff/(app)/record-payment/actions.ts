"use server";
// Record Client Payment: a consultant records money an existing client actually paid (to them or the office,
// including before the platform). It counts for nothing until Finance or an administrator approves it.
import { revalidatePath } from "next/cache";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity, notify } from "@/lib/activity";
import { normaliseRef } from "@/lib/finance";
import { nextRef } from "@/lib/refs";
import { isErr, storeUpload } from "@/lib/upload";
import { amountText } from "@/lib/fx-calc";
import { instalmentTable, mayRecord } from "@/lib/consultant-payments";
import { closedWhy } from "@/lib/app-status";

export type RState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 500) => String(fd.get(k) ?? "").trim().slice(0, n);
const METHODS = ["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "CARD"] as const;
const kigaliDay = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const refresh = (appId: string) => { for (const p of ["/staff/record-payment", "/staff/payment-approvals", `/staff/applications/${appId}`, `/portal/applications/${appId}`]) revalidatePath(p); };

/** Reads and checks the form. Returns the values, or an error message. */
async function readEntry(fd: FormData, appId: string) {
  const raw = str(fd, "amount", 30).replace(/[,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) <= 0) return { error: "Enter the amount actually received, e.g. 150000 or 450.50." };
  const currency = str(fd, "currency", 3);
  const [cur] = await db.select().from(s.currencies).where(eq(s.currencies.code, currency));
  if (!cur || !cur.active) return { error: "Choose the currency the client paid in." };
  const paidOn = str(fd, "paidAt", 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || paidOn > kigaliDay()) return { error: "Enter the date the client actually paid (not in the future)." };
  const method = str(fd, "method", 20) as (typeof METHODS)[number];
  if (!METHODS.includes(method)) return { error: "Choose how the client paid." };
  const reference = normaliseRef(str(fd, "reference", 80));
  if (reference.length < 3) return { error: "Enter the transaction reference, or a short description of the payment (e.g. cash receipt number)." };
  const t = await instalmentTable(appId);
  const pick = str(fd, "instalment", 3);
  const instalment = pick === "" || pick === "none" ? null : Number(pick);
  if (instalment !== null && !t.rows[instalment]) return { error: "Choose the instalment this payment belongs to." };
  if (instalment === null && t.rows.length) return { error: "Choose the instalment this payment belongs to." };
  const comment = str(fd, "comment", 2000);
  const proof = await storeUpload(fd.get("evidence"), { required: false, label: "the receipt or evidence", imagesAndPdfOnly: true });
  if (isErr(proof)) return { error: proof.error };
  return { cents: Math.round(Number(raw) * 100), amount: Number(raw).toFixed(2), currency, paidAt: new Date(`${paidOn}T12:00:00+02:00`), method, reference, instalment, row: instalment !== null ? t.rows[instalment] : null, comment: comment || null, proof };
}

/** Same reference already recorded (approved, or waiting) on any payment: refused, so nothing is counted twice. */
async function duplicate(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], reference: string, exceptId?: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`payref:${reference.toLowerCase()}`}))`);
  const [p] = await tx.select({ id: s.payments.id }).from(s.payments).where(sql`lower(${s.payments.reference}) = lower(${reference}) or lower(${s.payments.reference}) like lower(${`${reference}-%`})`).limit(1);
  if (p) return "already approved as a payment";
  const subs = await tx.select({ id: s.paymentSubmissions.id }).from(s.paymentSubmissions).where(and(sql`lower(${s.paymentSubmissions.reference}) = lower(${reference})`, inArray(s.paymentSubmissions.status, ["PENDING", "CORRECTION"])));
  return subs.some((x) => x.id !== exceptId) ? "already waiting for approval" : null;
}

export async function recordClientPayment(_: RState, fd: FormData): Promise<RState> {
  const user = await requireUser(["CONSULTANT", "ADMIN"]);
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, str(fd, "applicationId", 64)), with: { client: { columns: { name: true } } } });
  if (!app || !mayRecord(user, app)) return { error: "You can record payments only for clients assigned to you." };
  if (app.status === "ON_HOLD") return { error: closedWhy(app.status) };
  const e = await readEntry(fd, app.id);
  if ("error" in e) return { error: e.error };
  const res = await db.transaction(async (tx) => {
    const dup = await duplicate(tx, e.reference);
    if (dup) return { error: `Reference ${e.reference} is ${dup}. Check you aren't recording the same payment twice.` };
    const ref = await nextRef(tx, "PS");
    const [row] = await tx.insert(s.paymentSubmissions).values({
      source: "CONSULTANT", submissionRef: ref, applicationId: app.id, invoiceId: e.row?.invoiceId ?? null, instalmentIndex: e.instalment, submittedById: user.id,
      amount: e.amount, originalAmount: e.amount, originalCurrency: e.currency, method: e.method, reference: e.reference, paidAt: e.paidAt, consultantNote: e.comment,
      proofKey: e.proof?.key ?? null, proofName: e.proof?.name ?? null, proofMime: e.proof?.mime ?? null, status: "PENDING",
      history: [{ at: new Date().toISOString(), by: user.name, action: "submitted", note: e.comment }],
    }).returning({ id: s.paymentSubmissions.id });
    const what = `${amountText(e.cents, e.currency)} paid ${e.paidAt.toLocaleDateString("en-GB")}${e.row ? ` for instalment ${e.instalment! + 1} (${e.row.label})` : ""}`;
    await logActivity(tx, { actorId: user.id, action: "payment_entry.submitted", entityType: "payment_submission", entityId: row.id, applicationId: app.id, summary: `${user.name} recorded a client payment ${ref} on ${app.reference}: ${what}, ${e.method.toLowerCase().replace("_", " ")}, reference ${e.reference}; waiting for Finance approval` });
    for (const role of ["FINANCE", "ADMIN"] as const) await notify(tx, { role, title: "Payment submitted for approval", body: `${ref}: ${app.client.name} (${app.reference}), ${what}. Recorded by ${user.name}.`, link: "/staff/payment-approvals", section: "payments", applicationId: app.id, kind: "PAYMENT_ENTRY" });
    return { ok: `Payment ${ref} recorded and sent to Finance for approval. It counts only once approved.` };
  });
  refresh(app.id);
  return res;
}

/** The consultant corrects a payment Finance sent back, and resubmits it. */
export async function resubmitClientPayment(_: RState, fd: FormData): Promise<RState> {
  const user = await requireUser(["CONSULTANT", "ADMIN"]);
  const x = await db.query.paymentSubmissions.findFirst({ where: eq(s.paymentSubmissions.id, str(fd, "id", 64)), with: { application: true } });
  if (!x || x.source !== "CONSULTANT" || x.submittedById !== user.id) return { error: "Payment not found." };
  if (x.status !== "CORRECTION") return { error: "Only a payment sent back for correction can be changed." };
  const e = await readEntry(fd, x.applicationId);
  if ("error" in e) return { error: e.error };
  const changes: Record<string, [unknown, unknown]> = {};
  const was = { amount: x.originalAmount, currency: x.originalCurrency, paidAt: x.paidAt.toISOString().slice(0, 10), method: x.method, reference: x.reference, instalment: x.instalmentIndex };
  const now = { amount: e.amount, currency: e.currency, paidAt: e.paidAt.toISOString().slice(0, 10), method: e.method, reference: e.reference, instalment: e.instalment };
  for (const k of Object.keys(now) as (keyof typeof now)[]) if (String(was[k]) !== String(now[k])) changes[k] = [was[k], now[k]];
  const res = await db.transaction(async (tx) => {
    const [cur] = await tx.select({ status: s.paymentSubmissions.status }).from(s.paymentSubmissions).where(eq(s.paymentSubmissions.id, x.id)).for("update");
    if (cur.status !== "CORRECTION") return { error: "This payment has changed. Reload the page." };
    const dup = await duplicate(tx, e.reference, x.id);
    if (dup) return { error: `Reference ${e.reference} is ${dup}.` };
    await tx.update(s.paymentSubmissions).set({
      amount: e.amount, originalAmount: e.amount, originalCurrency: e.currency, method: e.method, reference: e.reference, paidAt: e.paidAt, instalmentIndex: e.instalment, invoiceId: e.row?.invoiceId ?? null,
      consultantNote: e.comment ?? x.consultantNote, status: "PENDING", ...(e.proof ? { proofKey: e.proof.key, proofName: e.proof.name, proofMime: e.proof.mime } : {}),
      history: [...x.history, { at: new Date().toISOString(), by: user.name, action: "corrected and resubmitted", note: e.comment, changes }],
    }).where(eq(s.paymentSubmissions.id, x.id));
    await logActivity(tx, { actorId: user.id, action: "payment_entry.resubmitted", entityType: "payment_submission", entityId: x.id, applicationId: x.applicationId, summary: `${user.name} corrected and resubmitted payment ${x.submissionRef} on ${x.application.reference}${Object.keys(changes).length ? ` (${Object.keys(changes).join(", ")} changed)` : ""}${e.proof ? "; new evidence attached" : ""}`, changes });
    if (x.reviewedById) await notify(tx, { userId: x.reviewedById, title: "Payment corrected and resubmitted", body: `${x.submissionRef} (${x.application.reference}) by ${user.name}.`, link: "/staff/payment-approvals", section: "payments", applicationId: x.applicationId });
    else for (const role of ["FINANCE", "ADMIN"] as const) await notify(tx, { role, title: "Payment corrected and resubmitted", body: `${x.submissionRef} (${x.application.reference}) by ${user.name}.`, link: "/staff/payment-approvals", section: "payments", applicationId: x.applicationId });
    return { ok: `${x.submissionRef} corrected and sent back to Finance.` };
  });
  refresh(x.applicationId);
  return res;
}

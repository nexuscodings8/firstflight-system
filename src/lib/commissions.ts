import "server-only";
// Consultant commissions: the standard rate, the record created when the client's initial payment is approved,
// accrual in the books, reversal, and balances. Registering, assigning, invoicing or a payment merely submitted
// never creates one: only Finance's (or an administrator's) approval of the payment that settles the client's
// first instalment does, once per application. Finance then approves it for payment and records payments.
import { and, eq, ne, notInArray, sql } from "drizzle-orm";
import { accrueCommission } from "./accounting/post";
import { db, schema as s } from "@/db";
import { logActivity, notify } from "./activity";
import { nextRef } from "./refs";
import { summarize, rwf } from "./commission-calc";


type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;

export type CommissionRate = { amount: number; currency: "RWF"; everyInstalment?: boolean };
export const DEFAULT_RATE: CommissionRate = { amount: 20000, currency: "RWF", everyInstalment: false };

export async function getCommissionRate(x: Exec = db): Promise<CommissionRate> {
  const [r] = await x.select({ v: s.settings.value }).from(s.settings).where(eq(s.settings.key, "commission_rate")).limit(1);
  const v = r?.v as Partial<CommissionRate> | undefined;
  return v && Number(v.amount) > 0 ? { amount: Number(v.amount), currency: "RWF", everyInstalment: v.everyInstalment === true } : DEFAULT_RATE;
}

/**
 * Called in the transaction that approves a client payment (approvePaymentTx). When that approval settles the
 * client's first instalment, the consultant responsible (who served the client, else the assigned consultant)
 * earns the standard commission, once per application (also enforced by a unique index). Later instalments earn
 * nothing unless Admin has turned on "a commission for every instalment".
 */
export async function commissionOnPayment(tx: Tx, o: { applicationId: string; invoiceId: string; paymentId: string; actorId: string }) {
  const [app] = await tx.select().from(s.applications).where(eq(s.applications.id, o.applicationId)).for("update");
  const [inv] = await tx.select().from(s.invoices).where(eq(s.invoices.id, o.invoiceId));
  if (!app || !inv || inv.status !== "PAID") return null;
  const plan = app.feePlan as { installments?: { invoiceId: string | null }[] } | null;
  const firstId = plan?.installments?.[0]?.invoiceId
    ?? (await tx.select({ id: s.invoices.id }).from(s.invoices).where(and(eq(s.invoices.applicationId, app.id), ne(s.invoices.status, "VOID"))).orderBy(s.invoices.createdAt).limit(1))[0]?.id;
  const rate = await getCommissionRate(tx);
  const initial = firstId === inv.id;
  if (!initial && !rate.everyInstalment) return null;
  const kind = initial ? "SERVICE" : "INSTALMENT";
  const [existing] = await tx.select({ id: s.commissions.id, reference: s.commissions.reference }).from(s.commissions)
    .where(and(eq(s.commissions.applicationId, app.id), eq(s.commissions.kind, kind), notInArray(s.commissions.status, ["CANCELLED", "REVERSED"]), ...(initial ? [] : [eq(s.commissions.invoiceId, inv.id)]))).limit(1);
  if (existing) return { duplicate: true as const, ...existing };
  const consultantId = app.servedById ?? app.consultantId;
  if (!consultantId) {
    await notify(tx, { role: "ADMIN", title: "Initial payment approved, no consultant", body: `${app.reference}: the initial payment was approved but no consultant is recorded for the client, so no commission was created. Assign a consultant or set "Consultant who served this client".`, link: `/staff/applications/${app.id}#served-by`, section: "commissions", applicationId: app.id });
    return null;
  }
  const [pay] = await tx.select().from(s.payments).where(eq(s.payments.id, o.paymentId));
  const reference = await nextRef(tx, "CM");
  const now = new Date();
  const [c] = await tx.insert(s.commissions).values({
    reference, kind, consultantId, clientId: app.clientId, applicationId: app.id, service: app.service, earnedOn: now, amount: String(rate.amount), currency: rate.currency,
    status: "EARNED", verifiedById: o.actorId, verifiedAt: now, createdById: o.actorId,
    paymentId: o.paymentId, invoiceId: inv.id, triggerAmount: inv.amount, triggerCurrency: inv.currency, paymentApprovedAt: pay?.createdAt ?? now,
    reason: initial ? null : `Instalment ${inv.number} paid`,
  }).returning({ id: s.commissions.id });
  if (!app.servedById) await tx.update(s.applications).set({ servedById: consultantId }).where(eq(s.applications.id, app.id));
  await syncAccrual(tx, c.id, o.actorId);
  const [k] = await tx.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, consultantId));
  const what = initial ? `the initial payment of ${app.reference} (${inv.number}, receipt ${pay?.receiptNumber})` : `instalment ${inv.number} of ${app.reference}`;
  await logActivity(tx, { actorId: o.actorId, action: "commission.created", entityType: "commission", entityId: c.id, applicationId: app.id, summary: `Commission ${reference} of ${rwf(String(rate.amount))} earned by ${k?.name}: Finance approved ${what}` });
  await notify(tx, { userId: consultantId, title: "Commission earned", body: `${reference}: ${rwf(String(rate.amount))}. ${initial ? "Your client's initial payment" : `Instalment ${inv.number}`} for ${app.reference} was approved.`, link: "/staff/commissions", section: "commissions" });
  await notify(tx, { role: "FINANCE", title: "Commission earned", body: `${reference}: ${k?.name}, ${app.reference} (${initial ? "initial payment approved" : "instalment approved"}). Approve it for payment when due.`, link: "/staff/commissions?status=EARNED", section: "commissions" });
  return { duplicate: false as const, id: c.id, reference };
}

/** Keeps the books in step with a commission (see accrueCommission in the accounting module). */
export async function syncAccrual(tx: Tx, commissionId: string, actorId: string | null) {
  await accrueCommission(tx, commissionId, actorId);
}

/** (Kept for earlier records.) Reopening a completed application: a commission not yet verified is cancelled; a verified one is flagged. */
export async function onApplicationReopened(tx: Tx, o: { applicationId: string; actorId: string; reference: string }) {
  const [c] = await tx.select().from(s.commissions).where(and(eq(s.commissions.applicationId, o.applicationId), eq(s.commissions.kind, "SERVICE"), ne(s.commissions.status, "CANCELLED"))).limit(1);
  if (!c) return;
  if (c.status === "PENDING") {
    await tx.update(s.commissions).set({ status: "CANCELLED", cancelledAt: new Date(), cancelledById: o.actorId, cancelReason: "Application reopened before the commission was verified" }).where(eq(s.commissions.id, c.id));
    await logActivity(tx, { actorId: o.actorId, action: "commission.cancelled", entityType: "commission", entityId: c.id, applicationId: o.applicationId, summary: `Commission ${c.reference} cancelled: ${o.reference} was reopened before verification` });
  } else {
    await notify(tx, { role: "FINANCE", title: "Commission: completed application reopened", body: `${o.reference} was reopened; its commission ${c.reference} is ${c.status.toLowerCase().replace("_", " ")}. Review it.`, link: `/staff/commissions?q=${encodeURIComponent(c.reference)}`, section: "commissions" });
  }
}

/** Balances for one consultant (or many). */
export async function accountOf(consultantId: string, x: Exec = db) {
  const [records, payments] = await Promise.all([
    x.select({ kind: s.commissions.kind, status: s.commissions.status, amount: s.commissions.amount, paidAmount: s.commissions.paidAmount }).from(s.commissions).where(eq(s.commissions.consultantId, consultantId)),
    x.select({ amount: s.commissionPayments.amount }).from(s.commissionPayments).where(eq(s.commissionPayments.consultantId, consultantId)),
  ]);
  return summarize(records, payments);
}

/** Commissions on an application whose initial payment was refunded or reversed: Finance reviews and reverses. */
export async function flagCommissionForReview(tx: Tx, o: { applicationId: string; why: string }) {
  const rows = await tx.select({ reference: s.commissions.reference, status: s.commissions.status }).from(s.commissions).where(and(eq(s.commissions.applicationId, o.applicationId), notInArray(s.commissions.status, ["CANCELLED", "REVERSED"]), notInArray(s.commissions.kind, ["ADJUSTMENT"])));
  for (const c of rows) await notify(tx, { role: "FINANCE", title: "Commission to review", body: `${c.reference} (${c.status.toLowerCase().replace("_", " ")}): ${o.why}. Reverse it if the initial payment no longer stands.`, link: `/staff/commissions?q=${encodeURIComponent(c.reference)}`, section: "commissions", applicationId: o.applicationId });
}

/** Pending commissions waiting for verification (sidebar count). */
export async function pendingCount() {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(s.commissions).where(eq(s.commissions.status, "PENDING"));
  return r?.n ?? 0;
}

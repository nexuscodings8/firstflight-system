import "server-only";
// Consultant commissions: the standard rate, the record created when a service is completed, and balances.
// A commission is created (Pending) only when an application is completed; registering or assigning a client
// never creates one. Finance or an administrator verifies it (Earned), approves it, and records payments.
import { and, eq, ne, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { logActivity, notify } from "./activity";
import { nextRef } from "./refs";
import { summarize, rwf } from "./commission-calc";


type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = typeof db | Tx;

export type CommissionRate = { amount: number; currency: "RWF" };
export const DEFAULT_RATE: CommissionRate = { amount: 20000, currency: "RWF" };

export async function getCommissionRate(x: Exec = db): Promise<CommissionRate> {
  const [r] = await x.select({ v: s.settings.value }).from(s.settings).where(eq(s.settings.key, "commission_rate")).limit(1);
  const v = r?.v as Partial<CommissionRate> | undefined;
  return v && Number(v.amount) > 0 ? { amount: Number(v.amount), currency: "RWF" } : DEFAULT_RATE;
}

/**
 * Called in the transaction that completes an application (or registers one already completed). Credits the
 * consultant who served the client (servedBy, else the assigned consultant). Never creates a second record for
 * the same service: an existing non-cancelled one is kept (also enforced by a unique index).
 */
export async function recordServiceCommission(tx: Tx, o: { applicationId: string; actorId: string; earnedOn?: Date | null; note?: string }) {
  const [app] = await tx.select().from(s.applications).where(eq(s.applications.id, o.applicationId)).for("update");
  if (!app || app.status !== "COMPLETED") return null;
  const [existing] = await tx.select({ id: s.commissions.id, reference: s.commissions.reference }).from(s.commissions)
    .where(and(eq(s.commissions.applicationId, app.id), eq(s.commissions.kind, "SERVICE"), ne(s.commissions.status, "CANCELLED"))).limit(1);
  if (existing) return { duplicate: true as const, ...existing };
  const consultantId = app.servedById ?? app.consultantId;
  if (!consultantId) {
    await notify(tx, { role: "ADMIN", title: "Completed service without a consultant", body: `${app.reference} was completed but no consultant is recorded as serving the client, so no commission was created. Set "Consultant who served this client".`, link: `/staff/applications/${app.id}#served-by`, section: "commissions", applicationId: app.id });
    return null;
  }
  const rate = await getCommissionRate(tx);
  const reference = await nextRef(tx, "CM");
  const earnedOn = o.earnedOn ?? app.completedAt ?? new Date();
  const [c] = await tx.insert(s.commissions).values({ reference, kind: "SERVICE", consultantId, clientId: app.clientId, applicationId: app.id, service: app.service, earnedOn, amount: String(rate.amount), currency: rate.currency, status: "PENDING", reason: o.note ?? null, createdById: o.actorId })
    .returning({ id: s.commissions.id });
  if (!app.servedById) await tx.update(s.applications).set({ servedById: consultantId }).where(eq(s.applications.id, app.id));
  const [k] = await tx.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, consultantId));
  await logActivity(tx, { actorId: o.actorId, action: "commission.created", entityType: "commission", entityId: c.id, applicationId: app.id, summary: `Commission ${reference} of ${rwf(String(rate.amount))} recorded for ${k?.name} for completing ${app.reference} (pending verification)` });
  await notify(tx, { userId: consultantId, title: "Commission recorded", body: `${reference}: ${rwf(String(rate.amount))} for completing ${app.reference}. It counts once Finance verifies it.`, link: "/staff/commissions", section: "commissions" });
  await notify(tx, { role: "FINANCE", title: "Commission to verify", body: `${reference}: ${k?.name}, ${app.reference} completed.`, link: "/staff/commissions?status=PENDING", section: "commissions" });
  return { duplicate: false as const, id: c.id, reference };
}

/** Reopening a completed application: a commission not yet verified is cancelled; a verified one is flagged. */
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

/** Pending commissions waiting for verification (sidebar count). */
export async function pendingCount() {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(s.commissions).where(eq(s.commissions.status, "PENDING"));
  return r?.n ?? 0;
}

"use server";
// Commission management (Finance and administrators): verify, approve, correct, cancel, adjust, pay, set the rate.
// Consultants can only read their own commissions: none of these accept a consultant. Every change is audited.
import { revalidatePath } from "next/cache";
import { postCommissionPayment } from "@/lib/accounting/post";
import { and, eq, inArray, notInArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity, notify } from "@/lib/activity";
import { nextRef } from "@/lib/refs";

import { normaliseRef } from "@/lib/finance";
import { allocate, cents, fromC, summarize, rwf } from "@/lib/commission-calc";
import { getCommissionRate, syncAccrual } from "@/lib/commissions";

export type CState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, max = 500) => String(fd.get(k) ?? "").trim().slice(0, max);
const ids = (fd: FormData) => [...new Set(fd.getAll("ids").map(String).filter((x) => /^[\w-]{8,64}$/.test(x)))].slice(0, 200);
const refresh = () => { revalidatePath("/staff/commissions"); revalidatePath("/staff/commissions/report"); };
const today = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const amountOf = (raw: string) => (/^-?\d+(\.\d{1,2})?$/.test(raw.replace(/[,\s]/g, "")) ? cents(raw.replace(/[,\s]/g, "")) : null);

/** Moves selected records from one status to the next (one or many at once). */
async function advance(fd: FormData, from: string, to: "EARNED" | "APPROVED", verb: string) {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const list = ids(fd);
  if (!list.length) return { error: "Select at least one commission." };
  const done = await db.transaction(async (tx) => {
    const rows = await tx.select().from(s.commissions).where(and(inArray(s.commissions.id, list), eq(s.commissions.status, from))).for("update");
    const now = new Date();
    const names = new Map((rows.length ? await tx.select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, rows.map((r) => r.consultantId))) : []).map((u) => [u.id, u.name]));
    for (const c of rows) {
      await tx.update(s.commissions).set(to === "EARNED" ? { status: to, verifiedById: user.id, verifiedAt: now } : { status: to, approvedById: user.id, approvedAt: now }).where(eq(s.commissions.id, c.id));
      await syncAccrual(tx, c.id, user.id);
      await logActivity(tx, { actorId: user.id, action: `commission.${to === "EARNED" ? "verified" : "approved"}`, entityType: "commission", entityId: c.id, applicationId: c.applicationId, summary: `${user.name} ${verb} commission ${c.reference} (${rwf(c.amount)}) for ${names.get(c.consultantId)}`, changes: { status: [from, to] } });
    }
    const byConsultant = new Map<string, typeof rows>();
    for (const c of rows) byConsultant.set(c.consultantId, [...(byConsultant.get(c.consultantId) ?? []), c]);
    for (const [k, list2] of byConsultant) {
      const total = list2.reduce((n, c) => n + cents(c.amount), 0);
      await notify(tx, { userId: k, title: to === "EARNED" ? "Commission verified" : "Commission approved for payment", body: `${list2.map((c) => c.reference).join(", ")}: ${rwf(fromC(total))} ${to === "EARNED" ? "verified and added to your earnings" : "approved for payment"}.`, link: "/staff/commissions", section: "commissions" });
    }
    return rows.length;
  });
  refresh();
  return done ? { ok: `${done} commission${done === 1 ? "" : "s"} ${verb}.` } : { error: "Those commissions were already handled. Refresh the page." };
}

export async function verifyCommissions(_: CState, fd: FormData): Promise<CState> { return advance(fd, "PENDING", "EARNED", "verified"); }
export async function approveCommissions(_: CState, fd: FormData): Promise<CState> { return advance(fd, "EARNED", "APPROVED", "approved for payment"); }

/** Corrects an unpaid commission's amount and/or the consultant credited, with the reason. */
export async function correctCommission(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const reason = str(fd, "reason", 500);
  if (reason.length < 5) return { error: "Give the reason for the correction." };
  const raw = str(fd, "amount", 30), newC = raw ? amountOf(raw) : null;
  if (raw && (newC === null || newC <= 0)) return { error: "Enter the corrected amount (more than 0)." };
  const consultantId = str(fd, "consultantId", 64) || null;
  const res = await db.transaction(async (tx): Promise<CState> => {
    const [c] = await tx.select().from(s.commissions).where(eq(s.commissions.id, str(fd, "id", 64))).for("update");
    if (!c || (c.kind !== "SERVICE" && c.kind !== "INSTALMENT")) return { error: "Commission not found." };
    if (c.status === "CANCELLED" || c.status === "REVERSED" || c.status === "PAID" || cents(c.paidAmount) > 0) return { error: "Only unpaid commissions can be corrected. Add an adjustment instead." };
    const k = consultantId && consultantId !== c.consultantId ? (await tx.select({ id: s.users.id, name: s.users.name }).from(s.users).where(and(eq(s.users.id, consultantId), eq(s.users.role, "CONSULTANT"))))[0] : null;
    if (consultantId && consultantId !== c.consultantId && !k) return { error: "Choose a consultant." };
    if (newC === null && !k) return { error: "Change the amount or the consultant." };
    const amount = newC !== null ? fromC(newC) : c.amount;
    await tx.update(s.commissions).set({ amount, consultantId: k?.id ?? c.consultantId, adjusted: true, reason }).where(eq(s.commissions.id, c.id));
    if (k && c.applicationId) await tx.update(s.applications).set({ servedById: k.id }).where(eq(s.applications.id, c.applicationId));
    await syncAccrual(tx, c.id, user.id);
    await logActivity(tx, { actorId: user.id, action: "commission.corrected", entityType: "commission", entityId: c.id, applicationId: c.applicationId, summary: `${user.name} corrected commission ${c.reference}: ${newC !== null ? `amount ${rwf(c.amount)} → ${rwf(amount)}` : ""}${newC !== null && k ? "; " : ""}${k ? `consultant changed to ${k.name}` : ""}. Reason: ${reason}`, changes: { amount: [c.amount, amount], consultantId: [c.consultantId, k?.id ?? c.consultantId] } });
    for (const who of new Set([c.consultantId, k?.id].filter(Boolean) as string[])) await notify(tx, { userId: who, title: "Commission corrected", body: `${c.reference}: ${reason}`, link: "/staff/commissions", section: "commissions" });
    return { ok: `Commission ${c.reference} corrected.` };
  });
  refresh();
  return res;
}

/** Cancels an unpaid commission (e.g. the service was not really completed), with the reason. */
export async function cancelCommission(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const reason = str(fd, "reason", 500);
  if (reason.length < 5) return { error: "Give the reason for cancelling." };
  const res = await db.transaction(async (tx): Promise<CState> => {
    const [c] = await tx.select().from(s.commissions).where(eq(s.commissions.id, str(fd, "id", 64))).for("update");
    if (!c || c.status === "CANCELLED" || c.status === "REVERSED") return { error: "Commission not found or already cancelled." };
    if (cents(c.paidAmount) !== 0) return { error: "Part of this commission is paid. Add a deduction adjustment instead." };
    await tx.update(s.commissions).set({ status: "CANCELLED", cancelledAt: new Date(), cancelledById: user.id, cancelReason: reason }).where(eq(s.commissions.id, c.id));
    await syncAccrual(tx, c.id, user.id);
    await logActivity(tx, { actorId: user.id, action: "commission.cancelled", entityType: "commission", entityId: c.id, applicationId: c.applicationId, summary: `${user.name} cancelled commission ${c.reference} (${rwf(c.amount)}): ${reason}`, changes: { status: [c.status, "CANCELLED"] } });
    await notify(tx, { userId: c.consultantId, title: "Commission cancelled", body: `${c.reference}: ${reason}`, link: "/staff/commissions", section: "commissions" });
    return { ok: `Commission ${c.reference} cancelled.` };
  });
  refresh();
  return res;
}

/** An authorised addition (+) or deduction (−) on a consultant's commission account, with its reason. */
export async function addAdjustment(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const reason = str(fd, "reason", 500);
  const c = amountOf(str(fd, "amount", 30));
  const sign = str(fd, "direction", 10) === "deduct" ? -1 : 1;
  if (c === null || c <= 0) return { error: "Enter the adjustment amount (more than 0)." };
  if (reason.length < 5) return { error: "Give the reason for the adjustment." };
  const amount = c * sign;
  const res = await db.transaction(async (tx): Promise<CState> => {
    const [k] = await tx.select({ id: s.users.id, name: s.users.name }).from(s.users).where(and(eq(s.users.id, str(fd, "consultantId", 64)), eq(s.users.role, "CONSULTANT"))).for("update");
    if (!k) return { error: "Choose the consultant." };
    const related = str(fd, "relatedId", 64) || null;
    const rel = related ? (await tx.select().from(s.commissions).where(and(eq(s.commissions.id, related), eq(s.commissions.consultantId, k.id))))[0] : null;
    if (related && !rel) return { error: "That commission record isn't this consultant's." };
    if (amount < 0) {
      // A deduction can't push the account below zero.
      const recs = await tx.select({ kind: s.commissions.kind, status: s.commissions.status, amount: s.commissions.amount, paidAmount: s.commissions.paidAmount }).from(s.commissions).where(eq(s.commissions.consultantId, k.id));
      const pays = await tx.select({ amount: s.commissionPayments.amount }).from(s.commissionPayments).where(eq(s.commissionPayments.consultantId, k.id));
      const acc = summarize(recs, pays);
      if (acc.outstanding + amount < 0) return { error: `The deduction is more than ${k.name}'s outstanding balance (${rwf(fromC(acc.outstanding))}).` };
    }
    const reference = await nextRef(tx, "CM");
    const [row] = await tx.insert(s.commissions).values({ reference, kind: "ADJUSTMENT", status: "ADJUSTED", consultantId: k.id, clientId: rel?.clientId ?? null, applicationId: rel?.applicationId ?? null, service: rel?.service ?? null, earnedOn: new Date(), amount: fromC(amount), currency: "RWF", reason, relatedId: rel?.id ?? null, createdById: user.id, approvedById: user.id, approvedAt: new Date() }).returning({ id: s.commissions.id });
    await syncAccrual(tx, row.id, user.id);
    await logActivity(tx, { actorId: user.id, action: "commission.adjusted", entityType: "commission", entityId: row.id, applicationId: rel?.applicationId ?? null, summary: `${user.name} ${amount > 0 ? "added" : "deducted"} ${rwf(fromC(Math.abs(amount)))} ${amount > 0 ? "to" : "from"} ${k.name}'s commissions (${reference}): ${reason}`, changes: { amount: [null, fromC(amount)] } });
    await notify(tx, { userId: k.id, title: "Commission adjustment", body: `${reference}: ${amount > 0 ? "+" : "−"}${rwf(fromC(Math.abs(amount)))}. ${reason}`, link: "/staff/commissions", section: "commissions" });
    return { ok: `Adjustment ${reference} recorded for ${k.name}.` };
  });
  refresh();
  return res;
}

/**
 * Records a commission payment to one consultant. It's allocated to their approved records (deductions first,
 * then oldest first) — or only to the records selected — so each record's paid amount and status update, the
 * outstanding balance drops, and the consultant is notified at once.
 */
export async function recordCommissionPayment(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const c = amountOf(str(fd, "amount", 30));
  const method = str(fd, "method", 20) as "BANK_TRANSFER" | "MOBILE_MONEY" | "CASH";
  const paymentReference = normaliseRef(str(fd, "paymentReference", 80)) || null;
  const paidOn = str(fd, "paidOn", 10);
  if (c === null || c <= 0) return { error: "Enter the amount paid." };
  if (!["BANK_TRANSFER", "MOBILE_MONEY", "CASH"].includes(method)) return { error: "Choose how the commission was paid." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || paidOn > today()) return { error: "Enter the payment date (not in the future)." };
  if (method !== "CASH" && (!paymentReference || paymentReference.length < 3)) return { error: "Enter the bank or mobile money reference." };
  const chosen = ids(fd);
  let notice: { consultantId: string; body: string } | null = null;
  const res = await db.transaction(async (tx): Promise<CState> => {
    const [k] = await tx.select({ id: s.users.id, name: s.users.name }).from(s.users).where(and(eq(s.users.id, str(fd, "consultantId", 64)), eq(s.users.role, "CONSULTANT"))).for("update");
    if (!k) return { error: "Choose the consultant." };
    if (paymentReference) {
      const [dupe] = await tx.select({ id: s.commissionPayments.id }).from(s.commissionPayments).where(eq(s.commissionPayments.paymentReference, paymentReference)).limit(1);
      if (dupe) return { error: `Payment reference ${paymentReference} is already recorded.` };
    }
    const all = await tx.select().from(s.commissions).where(and(eq(s.commissions.consultantId, k.id), notInArray(s.commissions.status, ["CANCELLED", "REVERSED"]))).for("update");
    const pool = chosen.length ? all.filter((r) => chosen.includes(r.id)) : all;
    if (chosen.length && pool.length !== chosen.length) return { error: "Some selected records aren't this consultant's. Refresh the page." };
    const a = allocate(pool, c);
    if ("error" in a) return a;
    const pays = await tx.select({ amount: s.commissionPayments.amount }).from(s.commissionPayments).where(eq(s.commissionPayments.consultantId, k.id));
    const before = summarize(all, pays);
    const balanceAfter = before.outstanding - c;
    const reference = await nextRef(tx, "CP");
    const [p] = await tx.insert(s.commissionPayments).values({ reference, consultantId: k.id, amount: fromC(c), currency: "RWF", method, paymentReference, paidOn: new Date(`${paidOn}T12:00:00+02:00`), note: str(fd, "note", 500) || null, balanceAfter: fromC(balanceAfter), recordedById: user.id }).returning({ id: s.commissionPayments.id });
    const refs: string[] = [];
    for (const l of a.lines) {
      const r = all.find((x) => x.id === l.id)!;
      const paid = cents(r.paidAmount) + l.cents;
      await tx.insert(s.commissionAllocations).values({ paymentId: p.id, commissionId: r.id, amount: fromC(l.cents) });
      await tx.update(s.commissions).set({ paidAmount: fromC(paid), status: paid === cents(r.amount) ? "PAID" : "PARTIALLY_PAID" }).where(eq(s.commissions.id, r.id));
      refs.push(r.reference);
    }
    await postCommissionPayment(tx, p.id); // into the books: commission expense up, the paying account down
    await logActivity(tx, { actorId: user.id, action: "commission.paid", entityType: "commission_payment", entityId: p.id, summary: `${user.name} recorded commission payment ${reference} of ${rwf(fromC(c))} to ${k.name} on ${paidOn}${paymentReference ? ` (${paymentReference})` : ""} for ${refs.join(", ")}; outstanding balance ${rwf(fromC(before.outstanding))} → ${rwf(fromC(balanceAfter))}` });
    const body = `Your commission payment of ${rwf(fromC(c))} has been recorded successfully. Your outstanding commission balance has been updated. Paid on ${paidOn}${paymentReference ? `, reference ${paymentReference}` : ""}, for ${refs.join(", ")}. Outstanding balance now: ${rwf(fromC(balanceAfter))}.`;
    await notify(tx, { userId: k.id, title: "Commission payment recorded", body, link: "/staff/commissions#payments", section: "commissions" });
    notice = { consultantId: k.id, body };
    return { ok: `Payment ${reference} of ${rwf(fromC(c))} recorded for ${k.name}. Outstanding balance: ${rwf(fromC(balanceAfter))}.` };
  });
  if (notice) refresh();
  return res;
}

/** The standard commission per completed client service (applies to commissions created from now on). */
export async function setCommissionRate(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const c = amountOf(str(fd, "amount", 30));
  if (c === null || c <= 0 || c > 100_000_000_00) return { error: "Enter the commission amount in RWF." };
  const old = await getCommissionRate();
  const everyInstalment = fd.get("everyInstalment") === "on";
  const value = { amount: c / 100, currency: "RWF", everyInstalment };
  await db.transaction(async (tx) => {
    await tx.insert(s.settings).values({ key: "commission_rate", value, updatedById: user.id }).onConflictDoUpdate({ target: s.settings.key, set: { value, updatedById: user.id, updatedAt: new Date() } });
    await logActivity(tx, { actorId: user.id, action: "commission.rate", entityType: "setting", entityId: "commission_rate", summary: `${user.name} changed the standard commission from ${rwf(String(old.amount))} to ${rwf(String(c / 100))} per client's approved initial payment${everyInstalment ? " (and every later instalment)" : ""}`, changes: { amount: [old.amount, c / 100], everyInstalment: [!!old.everyInstalment, everyInstalment] } });
  });
  refresh();
  return { ok: `Standard commission set to ${rwf(String(c / 100))}. It applies to initial payments approved from now on${everyInstalment ? ", and to later instalments" : ""}.` };
}

/** Admin: record or correct the consultant who served the client on an application (moves an unpaid commission). */
export async function setServedBy(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["ADMIN"]);
  const reason = str(fd, "reason", 500);
  if (reason.length < 5) return { error: "Give the reason for the change." };
  const res = await db.transaction(async (tx): Promise<CState> => {
    const [app] = await tx.select().from(s.applications).where(eq(s.applications.id, str(fd, "applicationId", 64))).for("update");
    if (!app) return { error: "Application not found." };
    const [k] = await tx.select({ id: s.users.id, name: s.users.name }).from(s.users).where(and(eq(s.users.id, str(fd, "servedById", 64)), eq(s.users.role, "CONSULTANT")));
    if (!k) return { error: "Choose the consultant who served the client." };
    if (k.id === app.servedById) return { error: `${k.name} is already recorded.` };
    const [cm] = await tx.select().from(s.commissions).where(and(eq(s.commissions.applicationId, app.id), eq(s.commissions.kind, "SERVICE"), notInArray(s.commissions.status, ["CANCELLED", "REVERSED"]))).for("update");
    if (cm && cents(cm.paidAmount) > 0) return { error: `Commission ${cm.reference} is already partly paid to the previous consultant. Use adjustments in Commissions instead.` };
    const [prev] = app.servedById ? await tx.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, app.servedById)) : [null];
    await tx.update(s.applications).set({ servedById: k.id }).where(eq(s.applications.id, app.id));
    if (cm) await tx.update(s.commissions).set({ consultantId: k.id, adjusted: true, reason: `Consultant corrected: ${reason}` }).where(eq(s.commissions.id, cm.id));
    await logActivity(tx, { actorId: user.id, action: "application.served_by", entityType: "application", entityId: app.id, applicationId: app.id, summary: `${user.name} changed the consultant who served ${app.reference} from ${prev?.name ?? "not recorded"} to ${k.name}${cm ? ` (commission ${cm.reference} moved)` : ""}: ${reason}`, changes: { servedById: [app.servedById, k.id] } });
    for (const who of new Set([cm?.consultantId, k.id].filter(Boolean) as string[])) if (cm) await notify(tx, { userId: who, title: "Commission consultant corrected", body: `${cm.reference} on ${app.reference} is now credited to ${k.name}. ${reason}`, link: "/staff/commissions", section: "commissions" });
    return { ok: `${k.name} is now recorded as the consultant who served this client.${cm ? ` Commission ${cm.reference} moved to them.` : ""}` };
  });
  revalidatePath(`/staff/applications/${str(fd, "applicationId", 64)}`); refresh();
  return res;
}

/**
 * Reverses a commission whose initial payment no longer stands (payment reversed, refunded, recorded in error).
 * What's unpaid stops being owed; any part already paid becomes a deduction from the consultant's next
 * commissions. Finance or administrators only, never the consultant concerned; the books follow.
 */
export async function reverseCommission(_: CState, fd: FormData): Promise<CState> {
  const user = await requireUser(["FINANCE", "ADMIN"]);
  const reason = str(fd, "reason", 500);
  if (reason.length < 5) return { error: "Give the reason for the reversal (e.g. initial payment refunded)." };
  const res = await db.transaction(async (tx): Promise<CState> => {
    const [c] = await tx.select().from(s.commissions).where(eq(s.commissions.id, str(fd, "id", 64))).for("update");
    if (!c || c.kind === "ADJUSTMENT") return { error: "Commission not found." };
    if (c.consultantId === user.id) return { error: "You can't reverse your own commission." };
    if (c.status === "CANCELLED" || c.status === "REVERSED") return { error: "This commission is already cancelled or reversed." };
    await tx.update(s.commissions).set({ status: "REVERSED", cancelledAt: new Date(), cancelledById: user.id, cancelReason: reason }).where(eq(s.commissions.id, c.id));
    await syncAccrual(tx, c.id, user.id);
    let recovery = "";
    if (cents(c.paidAmount) > 0) {
      const reference = await nextRef(tx, "CM");
      const [row] = await tx.insert(s.commissions).values({ reference, kind: "ADJUSTMENT", consultantId: c.consultantId, clientId: c.clientId, applicationId: c.applicationId, service: c.service, earnedOn: new Date(), amount: fromC(-cents(c.paidAmount)), currency: "RWF", status: "ADJUSTED", reason: `Recovery of ${c.reference} (reversed): ${reason}`, relatedId: c.id, createdById: user.id, approvedById: user.id, approvedAt: new Date() }).returning({ id: s.commissions.id });
      await syncAccrual(tx, row.id, user.id);
      recovery = ` ${rwf(c.paidAmount)} already paid is deducted from the next commissions (${reference}).`;
    }
    await logActivity(tx, { actorId: user.id, action: "commission.reversed", entityType: "commission", entityId: c.id, applicationId: c.applicationId, summary: `${user.name} reversed commission ${c.reference} (${rwf(c.amount)}): ${reason}.${recovery}`, changes: { status: [c.status, "REVERSED"] } });
    await notify(tx, { userId: c.consultantId, title: "Commission reversed", body: `${c.reference}: ${reason}.${recovery}`, link: "/staff/commissions", section: "commissions" });
    return { ok: `Commission ${c.reference} reversed.${recovery}` };
  });
  refresh();
  return res;
}

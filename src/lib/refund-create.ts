import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { logActivity, notify } from "./activity";
import { nextRef } from "./refs";
import { money } from "./format";
import { getRefundPolicy } from "./settings";
import { afterCompletion, refundEligibility } from "./refund-policy";
import { OPEN_STATES, firstPaymentAt } from "./refunds";
import { sameName } from "./contracts";
import { cutoffBlock, mainCurrency, refundableTotal, toMoney } from "./refund-calc";

const kigaliToday = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);

const str = (fd: FormData, k: string, n = 2000) => String(fd.get(k) ?? "").trim().slice(0, n);

/**
 * Validates and records a refund or reapplication request, from the client's online form or a paper form a staff
 * member uploads. Eligibility (period, cutoff, waiting periods), one open request per application and the
 * amount (from approved payments only) are decided here; a refund request suspends an active application at once.
 */
export async function createRefundRequest(o: { appId: string; fd: FormData; actor: { id: string; name: string; role: string }; source: "ONLINE" | "PAPER"; file: { key: string; name: string } | null }): Promise<{ ok: string } | { error: string }> {
  const { fd, actor } = o;
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, o.appId), with: { client: { columns: { id: true, name: true } }, invoices: { with: { payments: true } } } });
  if (!app) return { error: "Application not found." };
  if (app.status !== "ACTIVE" && app.status !== "COMPLETED") return { error: app.status === "ON_HOLD" ? "A refund request is already pending review on this application." : "This application is closed." };
  const kind = str(fd, "kind", 20) === "REAPPLICATION" ? "REAPPLICATION" : "REFUND";
  const policy = await getRefundPolicy(app.service);
  if (kind === "REAPPLICATION" && !policy.allowReapplication) return { error: "Reapplication instead of a refund isn't offered for this service." };
  if (app.status === "COMPLETED") {
    // After completion each option opens on its own date (completion date + its waiting period). Checked here, so
    // an early request sent straight to the server is refused just like the disabled button.
    if (!app.completedAt) return { error: "The completion date isn't recorded. Ask an administrator to set it." };
    const w = afterCompletion(app.completedAt, kind === "REFUND" ? policy.refundAfterCompletionDays : policy.reapplyAfterCompletionDays);
    if (w.state === "WAITING") return { error: `${kind === "REFUND" ? "Refund" : "Reapplication"} requests for this application open on ${w.opensOn.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Kigali" })} (in ${w.daysLeft} day${w.daysLeft === 1 ? "" : "s"}).` };
    if (kind === "REFUND" && !firstPaymentAt(app.invoices)) return { error: "Refunds apply to approved payments. There's none on this application." };
  } else {
    const elig = refundEligibility(policy, firstPaymentAt(app.invoices));
    if (elig.state === "NO_PAYMENT") return { error: elig.text };
    if (kind === "REFUND" && elig.state !== "OPEN") return { error: elig.text };
  }
  const reason = str(fd, "reason");
  if (reason.length < 10) return { error: "Explain the reason (at least a sentence)." };
  const declarationName = str(fd, "declarationName", 120);
  if (o.source === "ONLINE") {
    if (fd.get("declaration") !== "on") return { error: "Confirm that the information is correct." };
    if (!sameName(declarationName, app.client.name)) return { error: `Type your full name exactly as on your account (${app.client.name}) to sign.` };
  }
  // Refunds: the amount is never the client's choice. It's the total of approved payments (unpaid instalments
  // have none), minus refunds already paid; Finance or an administrator sets any deductions later.
  let amountPaid: string | null = null, currency: string | null = null;
  if (kind === "REFUND") {
    const pays = app.invoices.flatMap((i) => i.payments.map((p) => ({ amount: p.amount, currency: i.currency })));
    currency = mainCurrency(pays);
    const prior = await db.select({ amount: s.refundRequests.paidAmount, currency: s.refundRequests.currency }).from(s.refundRequests).where(and(eq(s.refundRequests.applicationId, app.id), eq(s.refundRequests.kind, "REFUND"), eq(s.refundRequests.state, "COMPLETED")));
    const total = refundableTotal(pays, prior, currency);
    if (total <= 0) return { error: "There's nothing to refund: no approved payment remains on this application." };
    amountPaid = toMoney(total);
    if (app.status === "ACTIVE") {
      const [est] = await db.select({ d: s.visaEstimates.expectedDate }).from(s.visaEstimates).where(eq(s.visaEstimates.applicationId, app.id)).orderBy(desc(s.visaEstimates.createdAt)).limit(1);
      const [visa] = await db.select({ id: s.caseFiles.id }).from(s.caseFiles).where(and(eq(s.caseFiles.applicationId, app.id), eq(s.caseFiles.kind, "VISA"))).limit(1);
      const why = cutoffBlock(policy.refundCutoff, { stage: app.stage, expectedVisaDate: est?.d ?? null, visaRecorded: !!visa }, kigaliToday());
      if (why) return { error: why };
    }
  }
  return db.transaction(async (tx) => {
    await tx.select({ id: s.applications.id }).from(s.applications).where(eq(s.applications.id, app.id)).for("update");
    const open = await tx.query.refundRequests.findFirst({ where: and(eq(s.refundRequests.applicationId, app.id), inArray(s.refundRequests.state, OPEN_STATES)), columns: { reference: true } });
    if (open) return { error: `Request ${open.reference} is still open on this application. Wait for it to finish before sending another.` };
    const [cur] = await tx.select({ status: s.applications.status, stage: s.applications.stage }).from(s.applications).where(eq(s.applications.id, app.id));
    if (cur.status !== "ACTIVE" && cur.status !== "COMPLETED") return { error: "This application's status changed. Refresh the page." };
    const reference = await nextRef(tx, "RF");
    const [r] = await tx.insert(s.refundRequests).values({
      reference, applicationId: app.id, clientId: app.clientId, reason, kind, state: kind === "REFUND" ? "PENDING_INITIAL_REVIEW" : "SUBMITTED", source: o.source,
      amountPaid, currency, paymentReference: str(fd, "paymentReference", 80) || null, holdStage: kind === "REFUND" && cur.status === "ACTIVE" ? cur.stage : null,
      declarationName: declarationName || null, formKey: o.file?.key ?? null, formName: o.file?.name ?? null, createdById: actor.id,
    }).returning({ id: s.refundRequests.id });
    const what = kind === "REFUND" ? "refund" : "reapplication";
    await logActivity(tx, { actorId: actor.id, action: `refund.submitted`, entityType: "refund", entityId: r.id, applicationId: app.id, summary: `${actor.name} submitted ${what} request ${reference} for ${app.reference}${o.source === "PAPER" ? " (paper form uploaded)" : ""}${kind === "REFUND" ? ` (total paid ${money(amountPaid, currency ?? "USD")})` : ""}` });
    const section = kind === "REAPPLICATION" ? "reapplication" : "refunds";
    if (kind === "REFUND") {
      // Processing stops at once: the application is suspended until Finance or an administrator decides.
      if (cur.status === "ACTIVE") {
        await tx.update(s.applications).set({ status: "ON_HOLD", holdReason: "REFUND_PENDING", heldAt: new Date() }).where(eq(s.applications.id, app.id));
        await logActivity(tx, { actorId: actor.id, action: "application.suspended", entityType: "application", entityId: app.id, applicationId: app.id, summary: `${app.reference} suspended: refund request ${reference} pending review`, changes: { status: ["ACTIVE", "ON_HOLD"] } });
      }
      for (const role of ["FINANCE", "ADMIN"] as const) await notify(tx, { role, title: "Refund request: initial review", body: `${reference} on ${app.reference} from ${app.client.name}. Total paid ${money(amountPaid, currency ?? "USD")}.`, link: `/staff/refunds?show=todo#${r.id}`, section, applicationId: app.id });
      if (app.consultantId) await notify(tx, { userId: app.consultantId, title: "Refund Request Pending Review – Application Processing Temporarily Suspended", body: `${app.client.name} asked for a refund on ${app.reference} (${reference}).`, link: `/staff/applications/${app.id}`, section, applicationId: app.id });
      await notify(tx, { userId: app.clientId, title: o.source === "PAPER" ? "Your refund request was recorded" : "Refund request submitted", body: `${reference}: pending initial review. Processing of ${app.reference} is suspended until FIRST FLIGHT decides.`, link: "/portal/refunds", section, applicationId: app.id });
    } else {
      const reviewLink = "/staff/refunds";
      await notify(tx, app.consultantId ? { userId: app.consultantId, title: `New ${what} request`, body: `${reference} on ${app.reference} needs your review.`, link: reviewLink, section, applicationId: app.id } : { role: "ADMIN", title: `New ${what} request`, body: `${reference} on ${app.reference} (no consultant assigned) needs a review.`, link: reviewLink, section, applicationId: app.id });
      if (o.source === "PAPER") await notify(tx, { userId: app.clientId, title: `Your ${what} request was recorded`, body: `${reference}: we've recorded your paper form. Track it in your portal.`, link: "/portal/refunds", section, applicationId: app.id });
    }
    return { ok: kind === "REFUND" ? `Refund request ${reference} submitted. It's pending initial review; processing of your application is suspended until then. You can track every step here.` : `Reapplication request ${reference} submitted. You can track every step here.` };
  });
}

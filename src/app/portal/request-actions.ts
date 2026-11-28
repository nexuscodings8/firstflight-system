"use server";
// Client requests on their own application: refunds (step 1 request, step 2 form) and service amendments.
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { logActivity, notify } from "@/lib/activity";
import { createRefundRequest } from "@/lib/refund-create";
import { isErr, storeUpload } from "@/lib/upload";

export type ReqState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 2000) => String(fd.get(k) ?? "").trim().slice(0, n);
import { AMENDMENT_KINDS } from "@/lib/requests";
import { closedWhy } from "@/lib/app-status";

async function ownApp(fd: FormData) {
  const user = await requireUser(["CLIENT"]);
  const app = await db.query.applications.findFirst({ where: and(eq(s.applications.id, str(fd, "applicationId", 64)), eq(s.applications.clientId, user.id)) });
  return { user, app };
}

/** The client's online refund or reapplication form (eligibility, amount and one-open-request rules are in createRefundRequest). */
export async function submitRefund(_: ReqState, fd: FormData): Promise<ReqState> {
  const { user, app } = await ownApp(fd);
  if (!app) return { error: "Application not found." };
  const file = await storeUpload(fd.get("supporting"), { required: false, label: "the supporting document", imagesAndPdfOnly: true });
  if (isErr(file)) return { error: file.error };
  const res = await createRefundRequest({ appId: app.id, fd, actor: user, source: "ONLINE", file });
  // Refresh only on success, so a refusal (e.g. too early) stays on screen next to the form.
  if ("ok" in res) { revalidatePath(`/portal/applications/${app.id}`); revalidatePath("/portal/refunds"); }
  return res;
}

/** A client asks to change something about their application. */
export async function requestAmendment(_: ReqState, fd: FormData): Promise<ReqState> {
  const { user, app } = await ownApp(fd);
  if (!app) return { error: "Application not found." };
  if (app.status !== "ACTIVE") return { error: app.status === "ON_HOLD" ? closedWhy(app.status) : "This application is closed. Send an enquiry instead." };
  const kind = str(fd, "kind", 20);
  const details = str(fd, "details");
  if (!(kind in AMENDMENT_KINDS)) return { error: "Choose what you want to change." };
  if (details.length < 10) return { error: "Describe the change you need." };
  await db.transaction(async (tx) => {
    const [a] = await tx.insert(s.amendmentRequests).values({ applicationId: app.id, clientId: user.id, kind, details }).returning();
    await logActivity(tx, { actorId: user.id, action: "amendment.requested", entityType: "amendment", entityId: a.id, applicationId: app.id, summary: `${user.name} asked to change ${app.reference}: ${AMENDMENT_KINDS[kind as keyof typeof AMENDMENT_KINDS].toLowerCase()}` });
    await notify(tx, app.consultantId ? { userId: app.consultantId, title: "Change requested", body: `${app.reference}: ${details.slice(0, 120)}`, link: `/staff/applications/${app.id}` } : { role: "ADMIN", title: "Change requested", body: `${app.reference}: ${details.slice(0, 120)}`, link: `/staff/applications/${app.id}` });
  });
  revalidatePath(`/portal/applications/${app.id}`);
  return { ok: "Change request sent to your consultant." };
}

/**
 * After a refund is accepted: the client fills in how to be paid, uploads the refund form they signed, and any
 * supporting documents. Also used to resubmit after a correction request (earlier uploads are kept).
 */
export async function submitRefundForm(_: ReqState, fd: FormData): Promise<ReqState> {
  const user = await requireUser(["CLIENT"]);
  const r = await db.query.refundRequests.findFirst({ where: and(eq(s.refundRequests.id, str(fd, "refundId", 64)), eq(s.refundRequests.clientId, user.id)), with: { application: { columns: { reference: true } } } });
  if (!r || r.kind !== "REFUND") return { error: "Refund request not found." };
  if (r.state !== "AWAITING_FORM" && r.state !== "CORRECTION_REQUIRED") return { error: "This refund form isn't waiting for you. Refresh the page." };
  const method = str(fd, "method", 20);
  if (method !== "BANK_TRANSFER" && method !== "MOBILE_MONEY") return { error: "Choose bank transfer or mobile money for the refund." };
  const accountName = str(fd, "accountName", 120), accountDetails = str(fd, "accountDetails", 300);
  if (accountName.length < 3) return { error: "Enter the name on the account." };
  if (accountDetails.length < 6) return { error: method === "MOBILE_MONEY" ? "Enter the mobile money number." : "Enter the bank name and account number." };
  if (fd.get("declaration") !== "on") return { error: "Confirm that you signed the form and the account is yours." };
  const signed = await storeUpload(fd.get("signedForm"), { required: true, label: "the signed refund form", imagesAndPdfOnly: true });
  if (isErr(signed) || !signed) return { error: isErr(signed) ? signed.error : "Upload the signed refund form." };
  const extra = fd.getAll("supporting").filter((f) => f instanceof File && f.size > 0).slice(0, 5);
  const docs: { key: string; name: string; mime: string; at: string }[] = [];
  for (const f of extra) {
    const u = await storeUpload(f, { required: false, label: "a supporting document", imagesAndPdfOnly: true });
    if (isErr(u)) return { error: u.error };
    if (u) docs.push({ ...u, at: new Date().toISOString() });
  }
  const res = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(s.refundRequests).where(eq(s.refundRequests.id, r.id)).for("update");
    if (cur.state !== "AWAITING_FORM" && cur.state !== "CORRECTION_REQUIRED") return { error: "This refund form was already submitted. Refresh the page." };
    // A resubmission keeps the earlier signed form in the record.
    const kept = [...(cur.supportingDocs ?? []), ...(cur.signedFormKey ? [{ key: cur.signedFormKey, name: `Earlier signed form: ${cur.signedFormName ?? "form"}`, mime: "application/pdf", at: (cur.formSubmittedAt ?? new Date()).toISOString() }] : []), ...docs];
    await tx.update(s.refundRequests).set({ state: "FORM_SUBMITTED", payoutMethod: method, accountName, accountDetails, signedFormKey: signed.key, signedFormName: signed.name, supportingDocs: kept, formSubmittedAt: new Date() }).where(eq(s.refundRequests.id, r.id));
    await logActivity(tx, { actorId: user.id, action: cur.state === "CORRECTION_REQUIRED" ? "refund.form_resubmitted" : "refund.form_submitted", entityType: "refund", entityId: r.id, applicationId: r.applicationId, summary: `${user.name} ${cur.state === "CORRECTION_REQUIRED" ? "resubmitted" : "submitted"} the signed refund form for ${r.reference}${docs.length ? ` with ${docs.length} supporting document${docs.length === 1 ? "" : "s"}` : ""}` });
    for (const role of ["FINANCE", "ADMIN"] as const) await notify(tx, { role, title: "Refund form submitted: final review", body: `${r.reference} on ${r.application.reference}`, link: `/staff/refunds#${r.id}`, section: "refunds", applicationId: r.applicationId });
    return { ok: "Signed refund form submitted. FIRST FLIGHT will review it and tell you the outcome." };
  });
  if (res.ok) { revalidatePath("/portal/refunds"); revalidatePath(`/portal/applications/${r.applicationId}`); revalidatePath("/staff/refunds"); }
  return res;
}

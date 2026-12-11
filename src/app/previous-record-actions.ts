"use server";
// Existing clients (served before the platform): documents and payments missing at registration are added later,
// on the application. These are records of the past: adding one never invoices, moves the stage or notifies the
// client. A record already on file is never duplicated. Previous payments wait for Finance like the others.
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { canWorkOnCase } from "@/lib/permissions";
import { logActivity, notify } from "@/lib/activity";
import { isErr, storeUpload } from "@/lib/upload";
import { fromCents, normaliseRef, parseAmount } from "@/lib/finance";
import { STAGE_LABEL, type Stage } from "@/lib/format";
import { NO_REFERENCE_NOTE, RECORD_LABEL, type RecordKind, freeReference, recordApplies, referenceTaken } from "@/lib/previous-records";

type St = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 500) => String(fd.get(k) ?? "").trim().slice(0, n);
const dateOf = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T12:00:00+02:00`) : null);
const METHODS = ["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "CARD"] as const;

async function load(fd: FormData) {
  const user = await requireUser(["CONSULTANT", "ADMIN"]);
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, str(fd, "applicationId", 64)) });
  if (!app) return { error: "Application not found." } as const;
  if (app.origin !== "EXISTING") return { error: "Only clients registered as existing clients have records from before the platform." } as const;
  if (!canWorkOnCase(user, app)) return { error: "Only the assigned consultant or an administrator can add records to this application." } as const;
  if (app.status !== "ACTIVE" && app.status !== "COMPLETED") return { error: "This application is closed." } as const;
  return { user, app } as const;
}
const refresh = (id: string) => { for (const p of [`/staff/applications/${id}`, `/portal/applications/${id}`]) revalidatePath(p); };

/** A signed contract, offer letter or visa from before the platform that wasn't available at registration. */
export async function addPreviousDocument(_: St, fd: FormData): Promise<St> {
  const r = await load(fd);
  if ("error" in r) return { error: r.error };
  const { user, app } = r;
  const kind = str(fd, "kind", 20) as RecordKind;
  if (!(kind in RECORD_LABEL)) return { error: "Choose which document this is." };
  const label = RECORD_LABEL[kind];
  if (!recordApplies(kind, app.stage, app.service)) return { error: `${label}: not applicable to a client at ${STAGE_LABEL[app.stage as Stage]}${kind === "OFFER_LETTER" && app.service === "VISA" ? " (visa services have no offer letter)" : ""}.` };
  const already = kind === "CONTRACT"
    ? await db.query.contracts.findFirst({ where: (c, { and: a, eq: e }) => a(e(c.applicationId, app.id), e(c.kind, "CONTRACT")), columns: { id: true } })
    : await db.query.caseFiles.findFirst({ where: (c, { and: a, eq: e }) => a(e(c.applicationId, app.id), e(c.kind, kind)), columns: { id: true } });
  if (already) return { error: `${label} is already on file for ${app.reference}.${kind === "CONTRACT" ? " To replace it, use Upload a new version under Contracts." : ""}` };
  const date = dateOf(str(fd, "date", 10));
  if (kind === "CONTRACT" && !date) return { error: "Enter the date the contract was signed." };
  if (date && +date > Date.now() + 86_400_000) return { error: "The date can't be in the future." };
  const file = await storeUpload(fd.get("file"), { required: true, label: `the ${label.toLowerCase()}`, imagesAndPdfOnly: true });
  if (isErr(file) || !file) return { error: isErr(file) ? file.error : "Attach the file." };
  await db.transaction(async (tx) => {
    const [row] = kind === "CONTRACT"
      ? await tx.insert(s.contracts).values({ applicationId: app.id, kind: "CONTRACT", method: "UPLOADED", title: "Service contract (signed before the platform)", signedAt: date!, storageKey: file.key, fileName: file.name, mimeType: file.mime, uploadedById: user.id }).returning({ id: s.contracts.id })
      : await tx.insert(s.caseFiles).values({ applicationId: app.id, kind, title: label, issuedOn: date, historical: true, storageKey: file.key, fileName: file.name, mimeType: file.mime, uploadedById: user.id }).returning({ id: s.caseFiles.id });
    await logActivity(tx, { actorId: user.id, action: "application.previous_record_added", entityType: kind === "CONTRACT" ? "contract" : "case_file", entityId: row.id, applicationId: app.id, summary: `${user.name} added the ${label.toLowerCase()} from before the platform to ${app.reference}${date ? ` (dated ${date.toLocaleDateString("en-GB")})` : ""}` });
  });
  refresh(app.id);
  return { ok: `${label} added to ${app.reference}.` };
}

/** A payment the client made before the platform, recorded after registration. It waits for Finance. */
export async function recordPreviousPayment(_: St, fd: FormData): Promise<St> {
  const r = await load(fd);
  if ("error" in r) return { error: r.error };
  const { user, app } = r;
  if (!recordApplies("PAYMENT", app.stage, app.service)) return { error: `A client at ${STAGE_LABEL[app.stage as Stage]} hasn't paid yet.` };
  const cents = parseAmount(str(fd, "amount", 30));
  if (cents === null || cents <= 0) return { error: "Enter the amount paid." };
  const paidAt = dateOf(str(fd, "paidOn", 10));
  if (!paidAt || +paidAt > Date.now() + 86_400_000) return { error: "Enter the date it was paid (not in the future)." };
  const method = str(fd, "method", 20) as (typeof METHODS)[number];
  if (!METHODS.includes(method)) return { error: "Choose how it was paid." };
  const currency = str(fd, "currency", 3) || "USD";
  const typed = normaliseRef(str(fd, "reference", 80));
  if (typed && typed.length < 3) return { error: "The reference is too short. Leave it empty if there is none." };
  if (typed && (await referenceTaken(typed))) return { error: `Reference ${typed} is already recorded in the system.` };
  const file = await storeUpload(fd.get("file"), { required: false, label: "the payment evidence", imagesAndPdfOnly: true });
  if (isErr(file)) return { error: file.error };
  const reference = typed || await freeReference(db, app.reference);
  await db.transaction(async (tx) => {
    const [ev] = file ? await tx.insert(s.caseFiles).values({ applicationId: app.id, kind: "PAYMENT_EVIDENCE", title: `Payment evidence ${reference}`, historical: true, storageKey: file.key, fileName: file.name, mimeType: file.mime, uploadedById: user.id }).returning({ id: s.caseFiles.id }) : [null];
    const [h] = await tx.insert(s.historicalPayments).values({ applicationId: app.id, amount: fromCents(cents), currency, method, reference, paidAt, evidenceFileId: ev?.id ?? null, note: typed ? null : NO_REFERENCE_NOTE, createdById: user.id }).returning({ id: s.historicalPayments.id });
    await logActivity(tx, { actorId: user.id, action: "historical_payment.recorded", entityType: "historical_payment", entityId: h.id, applicationId: app.id, summary: `${user.name} recorded a previous payment of ${currency} ${fromCents(cents)} (${reference}, paid ${paidAt.toLocaleDateString("en-GB")}) on ${app.reference}${file ? " with evidence" : ", without evidence"}; waiting for Finance` });
    await notify(tx, { role: "FINANCE", title: "Previous payment to validate", body: `${app.reference}: a payment made before the platform was recorded. Validate or reject it.`, link: `/staff/applications/${app.id}#historical` });
  });
  refresh(app.id);
  return { ok: `Previous payment ${reference} recorded. Finance validates it before it counts.` };
}

/** Evidence for a previous payment recorded without any (one piece of evidence per payment). */
export async function addPaymentEvidence(_: St, fd: FormData): Promise<St> {
  const r = await load(fd);
  if ("error" in r) return { error: r.error };
  const { user, app } = r;
  const h = await db.query.historicalPayments.findFirst({ where: eq(s.historicalPayments.id, str(fd, "paymentId", 64)) });
  if (!h || h.applicationId !== app.id) return { error: "Payment not found." };
  if (h.evidenceFileId) return { error: `Payment ${h.reference} already has evidence on file.` };
  const file = await storeUpload(fd.get("file"), { required: true, label: "the payment evidence", imagesAndPdfOnly: true });
  if (isErr(file) || !file) return { error: isErr(file) ? file.error : "Attach the evidence." };
  const done = await db.transaction(async (tx) => {
    const [cur] = await tx.select({ ev: s.historicalPayments.evidenceFileId }).from(s.historicalPayments).where(eq(s.historicalPayments.id, h.id)).for("update");
    if (cur.ev) return false; // someone else added it a moment ago
    const [ev] = await tx.insert(s.caseFiles).values({ applicationId: app.id, kind: "PAYMENT_EVIDENCE", title: `Payment evidence ${h.reference}`, historical: true, storageKey: file.key, fileName: file.name, mimeType: file.mime, uploadedById: user.id }).returning({ id: s.caseFiles.id });
    await tx.update(s.historicalPayments).set({ evidenceFileId: ev.id }).where(eq(s.historicalPayments.id, h.id));
    await logActivity(tx, { actorId: user.id, action: "historical_payment.evidence_added", entityType: "historical_payment", entityId: h.id, applicationId: app.id, summary: `${user.name} added evidence for previous payment ${h.reference} on ${app.reference}` });
    if (h.status === "PENDING") await notify(tx, { role: "FINANCE", title: "Evidence added to a previous payment", body: `${app.reference}: ${h.reference}`, link: `/staff/applications/${app.id}#historical` });
    return true;
  });
  if (!done) return { error: `Payment ${h.reference} already has evidence on file.` };
  refresh(app.id);
  return { ok: `Evidence added to payment ${h.reference}.` };
}

"use server";
// Visa processing workflow actions. Consultants (and administrators) move a visa application through its stages;
// the client completes the visa form. Every action re-checks access and the current stage on the server, writes
// the change and its activity record in one transaction, and notifies the people concerned.
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { canViewApplication, canWorkOnCase } from "@/lib/permissions";
import { logActivity, notify } from "@/lib/activity";
import { emailUser } from "@/lib/email";
import { isErr, storeUpload } from "@/lib/upload";
import { recordServiceCommission } from "@/lib/commissions";
import { activateDue } from "@/lib/fee-plan";
import { issueVisaFormIfReady, setVisaStage, visaBlock } from "@/lib/visa";
import { RESULT_TEXT, VISA_STAGE_LABEL, answersProblem, canSkip, visaIdx } from "@/lib/visa-flow";
import { closedWhy } from "@/lib/app-status";

export type VState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 1000) => String(fd.get(k) ?? "").trim().slice(0, n);
const kigaliDay = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const refresh = (id: string) => { for (const p of [`/staff/applications/${id}`, `/portal/applications/${id}`, "/staff/visa-services", "/staff/finance"]) revalidatePath(p); };
const fmt = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Africa/Kigali", dateStyle: "medium", timeStyle: "short" });

/** The visa application a consultant (assigned) or administrator may work on, with its visa case. */
async function staffCase(fd: FormData) {
  const user = await requireUser(["ADMIN", "CONSULTANT"]);
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, str(fd, "applicationId", 64)), with: { visaCase: true, visaForm: true } });
  if (!app || !canWorkOnCase(user, app)) return { error: "You can't work on this application." } as const;
  if (!app.visaStage || !app.visaCase) return { error: "This application doesn't follow the visa workflow." } as const;
  if (app.status !== "ACTIVE") return { error: closedWhy(app.status) } as const;
  return { user, app, vc: app.visaCase };
}

/** Sends the visa form now, if every required document is valid (normally automatic). */
export async function issueVisaForm(_: VState, fd: FormData): Promise<VState> {
  const c = await staffCase(fd);
  if ("error" in c) return { error: c.error };
  const r = await db.transaction((tx) => issueVisaFormIfReady(tx, c.app.id, c.user));
  refresh(c.app.id);
  if (r === "ISSUED") return { ok: "Visa form sent to the client." };
  if (r === "ALREADY") return { error: "The visa form has already been sent." };
  if (r === "NO_FORM") return { error: "No visa form is set up for this category and destination. An administrator adds one under Visa services; it's sent automatically." };
  return { error: "The form can only be sent once every required document is confirmed valid." };
}

/** The consultant reviewed the client's visa form: accept it, or send it back with what to correct. */
export async function reviewVisaForm(_: VState, fd: FormData): Promise<VState> {
  const c = await staffCase(fd);
  if ("error" in c) return { error: c.error };
  const f = c.app.visaForm;
  if (!f || f.status !== "SUBMITTED") return { error: "There's no submitted form to review." };
  const correct = str(fd, "decision", 10) === "correct", note = str(fd, "note", 1000);
  if (correct && note.length < 5) return { error: "Tell the client what to correct." };
  await db.transaction(async (tx) => {
    await tx.update(s.visaFormResponses).set(correct ? { status: "CORRECTION", correctionNote: note, reviewedById: c.user.id, reviewedAt: new Date() } : { reviewedById: c.user.id, reviewedAt: new Date(), correctionNote: null }).where(eq(s.visaFormResponses.id, f.id));
    await logActivity(tx, { actorId: c.user.id, action: correct ? "visa.form_correction" : "visa.form_reviewed", entityType: "application", entityId: c.app.id, applicationId: c.app.id, summary: correct ? `${c.user.name} asked the client to correct the visa form of ${c.app.reference}: ${note}` : `${c.user.name} reviewed the visa form of ${c.app.reference}` });
    if (correct) await notify(tx, { userId: c.app.clientId, title: "Please correct your visa form", body: `${c.app.reference}: ${note}`, link: `/portal/applications/${c.app.id}#visa-form`, section: "visa", applicationId: c.app.id });
  });
  if (correct) await emailUser(c.app.clientId, `Please correct your visa form (${c.app.reference})`, `Your consultant reviewed your visa form and needs a correction:\n\n${note}\n\nOpen it in your FIRST FLIGHT portal, correct it and submit it again.`, `/portal/applications/${c.app.id}#visa-form`);
  refresh(c.app.id);
  return { ok: correct ? "The client has been asked to correct the form." : "Form marked as reviewed." };
}

/** Records (or changes) the appointment and biometrics date, time, place and instructions. */
export async function scheduleVisaAppointment(_: VState, fd: FormData): Promise<VState> {
  const c = await staffCase(fd);
  if ("error" in c) return { error: c.error };
  if (c.app.visaStage !== "APPOINTMENT") return { error: `Appointments are arranged at ${VISA_STAGE_LABEL.APPOINTMENT}.` };
  const day = str(fd, "date", 10), time = str(fd, "time", 5), location = str(fd, "location", 300), instructions = str(fd, "instructions", 2000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return { error: "Enter the appointment date and time." };
  if (location.length < 3) return { error: "Enter where the appointment takes place." };
  const at = new Date(`${day}T${time}:00+02:00`);
  if (Number.isNaN(+at)) return { error: "Enter a valid date and time." };
  if (c.vc.appointmentStatus === "COMPLETED" && c.vc.biometricsStatus !== "PENDING") return { error: "The appointment and biometrics are already done." };
  const changed = c.vc.appointmentStatus === "SCHEDULED";
  await db.transaction(async (tx) => {
    await tx.update(s.visaCases).set({ appointmentAt: at, appointmentLocation: location, appointmentInstructions: instructions || null, appointmentStatus: c.vc.appointmentStatus === "COMPLETED" ? "COMPLETED" : "SCHEDULED", updatedAt: new Date() }).where(eq(s.visaCases.id, c.vc.id));
    await logActivity(tx, { actorId: c.user.id, action: changed ? "visa.appointment_changed" : "visa.appointment_scheduled", entityType: "application", entityId: c.app.id, applicationId: c.app.id, summary: `${c.user.name} ${changed ? "changed" : "scheduled"} the visa appointment for ${c.app.reference}: ${fmt(at)} at ${location}`, changes: { appointmentAt: [c.vc.appointmentAt?.toISOString() ?? null, at.toISOString()], location: [c.vc.appointmentLocation, location] } });
    await notify(tx, { userId: c.app.clientId, title: changed ? "Your visa appointment changed" : "Your visa appointment is scheduled", body: `${c.app.reference}: ${fmt(at)} at ${location}.${instructions ? ` ${instructions.slice(0, 200)}` : ""}`, link: `/portal/applications/${c.app.id}#visa-flow`, section: "visa", applicationId: c.app.id });
  });
  await emailUser(c.app.clientId, `Visa appointment ${changed ? "changed" : "scheduled"} (${c.app.reference})`, `Your visa appointment${c.vc.biometricsRequirement !== "NOT_REQUIRED" ? " and biometrics" : ""}: ${fmt(at)}\nLocation: ${location}${instructions ? `\n\nInstructions:\n${instructions}` : ""}`, `/portal/applications/${c.app.id}#visa-flow`);
  refresh(c.app.id);
  return { ok: `Appointment ${changed ? "changed" : "scheduled"}. The client has been notified.` };
}

/** Marks the appointment or the biometrics as completed, or as not required (where the category allows it). */
export async function updateVisaStep(_: VState, fd: FormData): Promise<VState> {
  const c = await staffCase(fd);
  if ("error" in c) return { error: c.error };
  if (c.app.visaStage !== "APPOINTMENT") return { error: `This is done at ${VISA_STAGE_LABEL.APPOINTMENT}.` };
  const part = str(fd, "part", 12), action = str(fd, "action", 14), reason = str(fd, "reason", 500);
  if (part !== "appointment" && part !== "biometrics") return { error: "Choose the appointment or the biometrics." };
  const requirement = part === "appointment" ? c.vc.appointmentRequirement : c.vc.biometricsRequirement;
  const what = part === "appointment" ? "appointment" : "biometrics";
  let set: Partial<typeof s.visaCases.$inferInsert>, summary: string, client: string;
  if (action === "complete") {
    if (part === "appointment" && c.vc.appointmentStatus !== "SCHEDULED") return { error: "Schedule the appointment first." };
    set = part === "appointment" ? { appointmentStatus: "COMPLETED", appointmentCompletedAt: new Date() } : { biometricsStatus: "COMPLETED", biometricsCompletedAt: new Date() };
    summary = `marked the ${what} completed`; client = part === "appointment" ? "Visa appointment completed" : "Biometrics completed";
  } else if (action === "not_required") {
    if (!canSkip(requirement, c.user.role)) return { error: `The ${what} is required for this visa category. Only an administrator can mark it not required.` };
    if (reason.length < 5) return { error: `Give the reason the ${what} isn't required.` };
    set = part === "appointment" ? { appointmentStatus: "NOT_REQUIRED" } : { biometricsStatus: "NOT_REQUIRED" };
    set.notRequiredReason = reason;
    summary = `marked the ${what} not required (${reason})`; client = `No ${what} needed`;
  } else return { error: "Choose what to record." };
  await db.transaction(async (tx) => {
    await tx.update(s.visaCases).set({ ...set, updatedAt: new Date() }).where(eq(s.visaCases.id, c.vc.id));
    await logActivity(tx, { actorId: c.user.id, action: `visa.${part}_${action}`, entityType: "application", entityId: c.app.id, applicationId: c.app.id, summary: `${c.user.name} ${summary} for ${c.app.reference}` });
    await notify(tx, { userId: c.app.clientId, title: client, body: `${c.app.reference}: your consultant updated your visa application.`, link: `/portal/applications/${c.app.id}#visa-flow`, section: "visa", applicationId: c.app.id });
  });
  refresh(c.app.id);
  return { ok: `${what[0].toUpperCase()}${what.slice(1)} ${action === "complete" ? "marked completed" : "marked not required"}.` };
}

/** Stage 5: the application was submitted to the embassy (date, embassy, reference, receipt). */
export async function recordEmbassySubmission(_: VState, fd: FormData): Promise<VState> {
  const c = await staffCase(fd);
  if ("error" in c) return { error: c.error };
  if (c.app.visaStage !== "APPOINTMENT") return { error: `The embassy submission is recorded after ${VISA_STAGE_LABEL.APPOINTMENT}.` };
  const pending = [c.vc.appointmentStatus !== "COMPLETED" && c.vc.appointmentStatus !== "NOT_REQUIRED" ? "the appointment" : null, c.vc.biometricsStatus === "PENDING" ? "the biometrics" : null].filter(Boolean);
  if (pending.length) return { error: `Complete ${pending.join(" and ")} first (or mark ${pending.length > 1 ? "them" : "it"} not required where allowed).` };
  const day = str(fd, "date", 10), embassy = str(fd, "embassy", 200), ref = str(fd, "reference", 120), note = str(fd, "note", 2000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > kigaliDay()) return { error: "Enter the date it was submitted (not in the future)." };
  if (embassy.length < 3) return { error: "Enter the embassy or visa centre." };
  const file = await storeUpload(fd.get("receipt"), { required: false, label: "the submission receipt", imagesAndPdfOnly: true });
  if (isErr(file)) return { error: file.error };
  const blocked = await db.transaction(async (tx) => {
    const [a] = await tx.select().from(s.applications).where(eq(s.applications.id, c.app.id)).for("update");
    if (a.visaStage !== "APPOINTMENT") return "This application has already moved on. Reload the page.";
    const why = await visaBlock(tx, a.id, "EMBASSY");
    if (why) return why;
    const at = new Date(`${day}T12:00:00+02:00`);
    await tx.update(s.visaCases).set({ embassySubmittedAt: at, embassyName: embassy, embassyReference: ref || null, embassyNote: note || null, updatedAt: new Date() }).where(eq(s.visaCases.id, c.vc.id));
    if (file) await tx.insert(s.caseFiles).values({ applicationId: a.id, kind: "VISA_SUBMISSION", title: "Embassy submission receipt", issuedOn: at, storageKey: file.key, fileName: file.name, mimeType: file.mime, uploadedById: c.user.id });
    await logActivity(tx, { actorId: c.user.id, action: "visa.embassy_submitted", entityType: "application", entityId: a.id, applicationId: a.id, summary: `${c.user.name} recorded the embassy submission of ${a.reference}: ${embassy} on ${day}${ref ? `, reference ${ref}` : ""}${file ? " (receipt uploaded)" : ""}` });
    await setVisaStage(tx, a, "EMBASSY", c.user.id, `submitted to ${embassy} on ${day}`, { notifyClient: `your application was submitted to ${embassy} on ${day}${ref ? ` (reference ${ref})` : ""}`, notifyConsultant: false });
    await activateDue(tx, a.id, c.user.id); // an instalment payable at embassy submission
    return null;
  });
  if (blocked) return { error: blocked };
  await emailUser(c.app.clientId, `Submitted to the embassy (${c.app.reference})`, `Your visa application was submitted to ${embassy} on ${day}.${ref ? ` Reference: ${ref}.` : ""} We'll tell you as soon as the decision arrives.`, `/portal/applications/${c.app.id}#visa-flow`);
  refresh(c.app.id);
  return { ok: "Embassy submission recorded. The client has been notified." };
}

/** Adds a supporting document to the embassy submission or the decision. */
export async function uploadVisaDocument(_: VState, fd: FormData): Promise<VState> {
  const user = await requireUser(["ADMIN", "CONSULTANT"]);
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, str(fd, "applicationId", 64)) });
  if (!app || !canWorkOnCase(user, app) || !app.visaStage) return { error: "You can't work on this application." };
  const kind = str(fd, "kind", 20);
  if (kind !== "VISA_SUBMISSION" && kind !== "VISA_DECISION") return { error: "Choose what the document is." };
  if (visaIdx(app.visaStage) < visaIdx(kind === "VISA_SUBMISSION" ? "EMBASSY" : "DECISION")) return { error: kind === "VISA_SUBMISSION" ? "Record the embassy submission first." : "Record the decision first." };
  const title = str(fd, "title", 120) || (kind === "VISA_SUBMISSION" ? "Embassy submission document" : "Official decision");
  const file = await storeUpload(fd.get("file"), { required: true, label: "the document", imagesAndPdfOnly: true });
  if (isErr(file) || !file) return { error: isErr(file) ? file.error : "Attach the document." };
  await db.transaction(async (tx) => {
    const [f] = await tx.insert(s.caseFiles).values({ applicationId: app.id, kind, title, storageKey: file.key, fileName: file.name, mimeType: file.mime, uploadedById: user.id }).returning({ id: s.caseFiles.id });
    await logActivity(tx, { actorId: user.id, action: "visa.document_uploaded", entityType: "case_file", entityId: f.id, applicationId: app.id, summary: `${user.name} uploaded "${title}" to ${app.reference}` });
    await notify(tx, { userId: app.clientId, title: "New visa document", body: `${app.reference}: "${title}" is in your portal.`, link: `/portal/applications/${app.id}#visa-flow`, section: "visa", applicationId: app.id });
  });
  refresh(app.id);
  return { ok: `"${title}" uploaded. The client can open it.` };
}

/** Stage 6: the official decision. Approved completes the application; refused or withdrawn closes it. */
export async function recordVisaDecision(_: VState, fd: FormData): Promise<VState> {
  const c = await staffCase(fd);
  if ("error" in c) return { error: c.error };
  const reopen = c.app.visaStage === "DECISION" && c.vc.decisionResult === "OTHER";
  if (c.app.visaStage !== "EMBASSY" && !reopen) return { error: `The decision is recorded once the application is ${VISA_STAGE_LABEL.EMBASSY.toLowerCase()}.` };
  const outcome = c.vc.outcomes.find((o) => o.label === str(fd, "outcome", 60));
  if (!outcome) return { error: "Choose the decision." };
  const day = str(fd, "date", 10), note = str(fd, "note", 2000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > kigaliDay()) return { error: "Enter the decision date (not in the future)." };
  if (outcome.result !== "APPROVED" && note.length < 5) return { error: "Explain the decision for the client." };
  const file = await storeUpload(fd.get("file"), { required: false, label: "the decision document", imagesAndPdfOnly: true });
  if (isErr(file)) return { error: file.error };
  const status = outcome.result === "APPROVED" ? "COMPLETED" : outcome.result === "REJECTED" ? "UNSUCCESSFUL" : outcome.result === "WITHDRAWN" ? "WITHDRAWN" : "ACTIVE";
  const err = await db.transaction(async (tx) => {
    const [a] = await tx.select().from(s.applications).where(eq(s.applications.id, c.app.id)).for("update");
    if (a.status !== "ACTIVE" || (a.visaStage !== "EMBASSY" && !(a.visaStage === "DECISION" && reopen))) return "This application has already moved on. Reload the page.";
    const at = new Date(`${day}T12:00:00+02:00`);
    await tx.update(s.visaCases).set({ decisionOutcome: outcome.label, decisionResult: outcome.result, decisionAt: at, decisionNote: note || null, updatedAt: new Date() }).where(eq(s.visaCases.id, c.vc.id));
    if (file) await tx.insert(s.caseFiles).values({ applicationId: a.id, kind: "VISA_DECISION", title: `Official decision: ${outcome.label}`, issuedOn: at, storageKey: file.key, fileName: file.name, mimeType: file.mime, uploadedById: c.user.id });
    if (a.visaStage !== "DECISION") await setVisaStage(tx, a, "DECISION", c.user.id, `decision: ${outcome.label}`, { notifyClient: `decision received: ${outcome.label}`, notifyConsultant: false });
    await activateDue(tx, a.id, c.user.id); // an instalment payable after the decision
    if (status !== "ACTIVE") {
      await tx.update(s.applications).set({ status, ...(status === "COMPLETED" ? { stage: "COMPLETED" as const, completedAt: new Date() } : {}) }).where(eq(s.applications.id, a.id));
      if (status === "COMPLETED") await recordServiceCommission(tx, { applicationId: a.id, actorId: c.user.id });
    }
    await tx.insert(s.applicationUpdates).values({ applicationId: a.id, authorId: c.user.id, body: `Visa decision: ${outcome.label} (${day}).${note ? ` ${note}` : ""}`, visibility: "CLIENT" });
    await logActivity(tx, { actorId: c.user.id, action: "visa.decision", entityType: "application", entityId: a.id, applicationId: a.id, summary: `${c.user.name} recorded the visa decision for ${a.reference}: ${outcome.label} on ${day} (${RESULT_TEXT[outcome.result]})${file ? "; decision document uploaded" : ""}`, changes: { decision: [c.vc.decisionOutcome, outcome.label], status: [a.status, status] } });
    await notify(tx, { userId: a.clientId, title: `Visa decision: ${outcome.label}`, body: `${a.reference}: ${note || "open your portal for details."}`, link: `/portal/applications/${a.id}#visa-flow`, section: "visa", applicationId: a.id });
    await notify(tx, { role: "ADMIN", title: `Visa decision recorded: ${outcome.label}`, body: `${a.reference} (${c.vc.categoryName}, ${c.vc.destinationName}).`, link: `/staff/applications/${a.id}#visa-flow`, section: "visa", applicationId: a.id });
    return null;
  });
  if (err) return { error: err };
  await emailUser(c.app.clientId, `Visa decision: ${outcome.label} (${c.app.reference})`, `The decision on your ${c.vc.categoryName} application for ${c.vc.destinationName} has been received: ${outcome.label} (${day}).${note ? `\n\n${note}` : ""}${file ? "\n\nThe official decision document is in your FIRST FLIGHT portal." : ""}`, `/portal/applications/${c.app.id}#visa-flow`);
  refresh(c.app.id);
  return { ok: `Decision recorded: ${outcome.label}. The client has been notified.` };
}

/** The client completes and submits the visa form (or a corrected version of it). */
export async function submitVisaForm(_: VState, fd: FormData): Promise<VState> {
  const user = await requireUser(["CLIENT"]);
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, str(fd, "applicationId", 64)), with: { visaForm: true } });
  if (!app || !canViewApplication(user, app) || !app.visaForm) return { error: "Form not found." };
  if (app.status !== "ACTIVE") return { error: closedWhy(app.status) };
  const f = app.visaForm;
  if (f.status === "SUBMITTED") return { error: "You've already submitted this form. Your consultant will tell you if anything needs correcting." };
  const answers: Record<string, string> = {};
  const files = { ...f.files };
  for (const field of f.fields) {
    if (field.type === "file") {
      const up = await storeUpload(fd.get(`file_${field.key}`), { required: false, label: field.label.toLowerCase(), imagesAndPdfOnly: true });
      if (isErr(up)) return { error: up.error };
      if (up) files[field.key] = up;
    } else answers[field.key] = str(fd, `a_${field.key}`, field.type === "textarea" ? 4000 : 300);
  }
  const bad = answersProblem(f.fields, answers, files);
  if (bad) return { error: bad };
  const correction = f.status === "CORRECTION";
  const err = await db.transaction(async (tx) => {
    const [cur] = await tx.select({ status: s.visaFormResponses.status }).from(s.visaFormResponses).where(eq(s.visaFormResponses.id, f.id)).for("update");
    if (cur.status === "SUBMITTED") return "You've already submitted this form.";
    await tx.update(s.visaFormResponses).set({ answers, files, status: "SUBMITTED", submittedAt: new Date(), correctionNote: correction ? f.correctionNote : null }).where(eq(s.visaFormResponses.id, f.id));
    await logActivity(tx, { actorId: user.id, action: correction ? "visa.form_resubmitted" : "visa.form_submitted", entityType: "application", entityId: app.id, applicationId: app.id, summary: `${user.name} ${correction ? "submitted a corrected" : "completed and submitted the"} visa form "${f.title}" for ${app.reference}` });
    if (app.consultantId) await notify(tx, { userId: app.consultantId, title: correction ? "Visa form corrected" : "Visa form submitted", body: `${app.reference}: the client ${correction ? "corrected and resubmitted" : "completed and submitted"} "${f.title}".`, link: `/staff/applications/${app.id}#visa-form`, section: "visa", applicationId: app.id });
    const [a] = await tx.select().from(s.applications).where(eq(s.applications.id, app.id)).for("update");
    if (a.visaStage === "DOCUMENTS") {
      await setVisaStage(tx, a, "FORM_COMPLETED", user.id, "the client submitted the visa form", { notifyClient: "thank you, your visa form is submitted. Finance will send your invoice" });
      await notify(tx, { role: "FINANCE", title: "Visa form completed: invoice to generate", body: `${a.reference}: the client submitted the visa form. Set the invoice amount and whether it's paid in full or in instalments.`, link: `/staff/applications/${a.id}#schedule`, section: "payments", applicationId: a.id });
      await activateDue(tx, a.id, null);
    }
    return null;
  });
  if (err) return { error: err };
  revalidatePath(`/portal/applications/${app.id}`);
  revalidatePath(`/staff/applications/${app.id}`);
  return { ok: correction ? "Corrected form submitted. Your consultant has been told." : "Visa form submitted. Finance will send your invoice; you'll be notified." };
}

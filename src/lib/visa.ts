import "server-only";
// The visa processing workflow on the server: starting a case, issuing the visa form once documents are valid,
// moving between stages, and the payment condition before Appointment and biometrics. Every function here runs
// inside the caller's transaction.
import { and, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { logActivity, notify } from "./activity";
import { countryName } from "./locations";
import { planConfirmed, type FeePlan } from "./fees";
import { GENERAL_STAGE, VISA_STAGE_LABEL, documentsValid, pickForm, visaIdx, visaPaymentBlock, type VisaStage } from "./visa-flow";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Opens the visa case of a new visa application: the category's requirements as they are today. */
export async function startVisaCase(tx: Tx, appId: string, o: { guidanceId: string | null; categoryId: string | null; dest: string }) {
  const g = o.guidanceId ? await tx.query.visaGuidance.findFirst({ where: eq(s.visaGuidance.id, o.guidanceId), with: { category: true } }) : null;
  const cat = g?.category ?? (o.categoryId ? await tx.query.visaCategories.findFirst({ where: eq(s.visaCategories.id, o.categoryId) }) : null);
  if (!cat) return;
  const dest = g?.destinationIso ?? o.dest;
  const [c] = await tx.select({ name: s.countries.name }).from(s.countries).where(eq(s.countries.isoCode, dest));
  await tx.insert(s.visaCases).values({
    applicationId: appId, categoryId: cat.id, categoryName: cat.name, destinationIso: dest, destinationName: c?.name ?? countryName(dest) ?? dest,
    appointmentRequirement: cat.appointmentRequirement, biometricsRequirement: cat.biometricsRequirement, processingNotes: cat.processingNotes, outcomes: cat.outcomes,
    appointmentStatus: cat.appointmentRequirement === "NOT_REQUIRED" ? "NOT_REQUIRED" : "PENDING",
    biometricsStatus: cat.biometricsRequirement === "NOT_REQUIRED" ? "NOT_REQUIRED" : "PENDING",
  }).onConflictDoNothing();
}

/** Moves a visa application to another stage (and the general stage kept alongside). */
export async function setVisaStage(tx: Tx, app: { id: string; reference: string; clientId: string; consultantId: string | null; visaStage: string | null }, to: VisaStage, actorId: string | null, why: string, opts: { notifyClient?: string; notifyConsultant?: boolean } = {}) {
  await tx.update(s.applications).set({ visaStage: to, stage: GENERAL_STAGE[to] }).where(eq(s.applications.id, app.id));
  await logActivity(tx, { actorId, action: "visa.stage", entityType: "application", entityId: app.id, applicationId: app.id, summary: `${app.reference} moved to ${VISA_STAGE_LABEL[to]} (${why})`, changes: { visaStage: [app.visaStage, to] } });
  await notify(tx, { userId: app.clientId, title: `Your visa application moved to ${VISA_STAGE_LABEL[to]}`, body: `${app.reference}: ${opts.notifyClient ?? why}.`, link: `/portal/applications/${app.id}#visa-flow`, section: "visa", applicationId: app.id });
  if (app.consultantId && opts.notifyConsultant !== false) await notify(tx, { userId: app.consultantId, title: "Visa application moved on", body: `${app.reference} is now at ${VISA_STAGE_LABEL[to]} (${why}).`, link: `/staff/applications/${app.id}#visa-flow`, section: "visa", applicationId: app.id });
}

/** Instalments of the schedule with whether each is paid (only approved payments make an invoice paid). */
export async function visaRows(x: typeof db | Tx, appId: string) {
  const [app] = await x.select({ feePlan: s.applications.feePlan }).from(s.applications).where(eq(s.applications.id, appId));
  const plan = app?.feePlan as FeePlan | null;
  if (!plan) return { rows: null, confirmed: false };
  const ids = plan.installments.map((r) => r.invoiceId).filter((v): v is string => !!v);
  const invs = ids.length ? await x.select({ id: s.invoices.id, status: s.invoices.status }).from(s.invoices).where(inArray(s.invoices.id, ids)) : [];
  const st = new Map(invs.map((i) => [i.id, i.status]));
  return { rows: plan.installments.map((r) => ({ label: r.label, condition: r.condition, paid: !!r.invoiceId && st.get(r.invoiceId) === "PAID", historical: r.historical })), confirmed: planConfirmed(plan) };
}

/** Why the application can't enter a stage because of payments, or null. */
export async function visaBlock(x: typeof db | Tx, appId: string, target: VisaStage) {
  const { rows, confirmed } = await visaRows(x, appId);
  return visaPaymentBlock(target, rows, confirmed);
}

/**
 * Stage 3 → 4 on its own: once Finance has approved the payment the visa terms require, the application moves to
 * Appointment and biometrics and the consultant is told. Pending, rejected or unverified payments never count.
 */
export async function visaAdvance(tx: Tx, appId: string, actorId: string | null) {
  const [app] = await tx.select().from(s.applications).where(eq(s.applications.id, appId));
  if (!app?.visaStage || app.status !== "ACTIVE" || app.visaStage !== "FORM_COMPLETED") return false;
  const { rows, confirmed } = await visaRows(tx, appId);
  if (!rows || !confirmed || visaPaymentBlock("APPOINTMENT", rows, confirmed)) return false;
  await setVisaStage(tx, app, "APPOINTMENT", actorId, "the required payment is approved", { notifyClient: "your payment is approved. Your consultant will arrange your appointment and biometrics" });
  return true;
}

/**
 * Issues the visa form for the category and destination, only once every required document is confirmed valid.
 * Returns what happened. When no form is set up yet, administrators are told (the form goes out as soon as one is).
 */
export async function issueVisaFormIfReady(tx: Tx, appId: string, actor: { id: string; name: string } | null): Promise<"ISSUED" | "ALREADY" | "NOT_READY" | "NO_FORM" | "NOT_VISA"> {
  const [app] = await tx.select().from(s.applications).where(eq(s.applications.id, appId)).for("update");
  if (!app?.visaStage) return "NOT_VISA";
  if (app.status !== "ACTIVE" || visaIdx(app.visaStage) > visaIdx("DOCUMENTS") || !app.consultantId) return "NOT_READY";
  const [existing] = await tx.select({ id: s.visaFormResponses.id }).from(s.visaFormResponses).where(eq(s.visaFormResponses.applicationId, appId));
  if (existing) return "ALREADY";
  const items = await tx.select({ mandatory: s.checklistItems.mandatory, state: s.checklistItems.state }).from(s.checklistItems).where(eq(s.checklistItems.applicationId, appId));
  if (!documentsValid(items)) return "NOT_READY";
  const [vc] = await tx.select().from(s.visaCases).where(eq(s.visaCases.applicationId, appId));
  if (!vc?.categoryId) return "NO_FORM";
  const form = pickForm(await tx.select().from(s.visaForms).where(and(eq(s.visaForms.categoryId, vc.categoryId), eq(s.visaForms.active, true))), vc.categoryId, vc.destinationIso);
  if (!form) {
    await notify(tx, { role: "ADMIN", title: "Visa form needed", body: `${app.reference}: documents are valid, but no ${vc.categoryName} form is set up for ${vc.destinationName}. Add one under Visa services; it's sent automatically.`, link: "/staff/visa-services#forms", section: "visa", applicationId: appId, kind: "VISA_FORM_MISSING" });
    return "NO_FORM";
  }
  await tx.insert(s.visaFormResponses).values({ applicationId: appId, formId: form.id, formVersion: form.version, title: form.title, instructions: form.instructions, fields: form.fields, templateKey: form.templateKey, templateName: form.templateName, templateMime: form.templateMime, issuedById: actor?.id ?? null });
  await logActivity(tx, { actorId: actor?.id ?? null, action: "visa.form_issued", entityType: "application", entityId: appId, applicationId: appId, summary: `${actor ? `${actor.name} issued` : "Documents validated: issued automatically"} the visa form "${form.title}" (version ${form.version}) for ${app.reference}` });
  await notify(tx, { userId: app.clientId, title: "Your visa application form is ready", body: `${app.reference}: your documents are approved. Complete and submit "${form.title}" in your portal.`, link: `/portal/applications/${appId}#visa-form`, section: "visa", applicationId: appId });
  if (app.consultantId) await notify(tx, { userId: app.consultantId, title: "Documents approved: visa form sent", body: `${app.reference}: "${form.title}" was sent to the client.`, link: `/staff/applications/${appId}#visa-flow`, section: "visa", applicationId: appId });
  return "ISSUED";
}

/** Sends the form to every visa application that was waiting for one (called when Admin adds or updates a form). */
export async function issueWaitingForms(tx: Tx, actor: { id: string; name: string }) {
  const waiting = await tx.select({ id: s.applications.id }).from(s.applications).where(and(eq(s.applications.visaStage, "DOCUMENTS"), eq(s.applications.status, "ACTIVE")));
  let n = 0;
  for (const a of waiting) if ((await issueVisaFormIfReady(tx, a.id, actor)) === "ISSUED") n++;
  return n;
}

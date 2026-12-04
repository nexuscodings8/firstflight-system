"use server";
// Consultant (and admin) case work on one application. Every action re-checks access on the server,
// writes the change and its activity record in one transaction, then notifies and emails after it commits.
import { stageBlock } from "@/lib/schedule";
import { checkChange, closedWhy, describe, type Change } from "@/lib/app-status";
import { resolveNotices } from "@/lib/notices";
import { factsFor } from "@/lib/progress";
import { activateDue } from "@/lib/fee-plan";
import { planConfirmed, type FeePlan } from "@/lib/fees";
import { revalidatePath } from "next/cache";
import { and, eq, max } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { canWorkOnCase } from "@/lib/permissions";
import { logActivity, notify } from "@/lib/activity";
import { emailUser } from "@/lib/email";
import { STAGES, STAGE_LABEL, label } from "@/lib/format";
import { issueVisaFormIfReady } from "@/lib/visa";

export type CaseState = { ok?: string; error?: string } | undefined;

const str = (fd: FormData, k: string, n = 2000) => String(fd.get(k) ?? "").trim().slice(0, n);

async function loadCase(appId: string) {
  const user = await requireUser(["ADMIN", "CONSULTANT"]);
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, appId) });
  if (!app || !canWorkOnCase(user, app)) return { user, app: null };
  return { user, app };
}

const refresh = (id: string) => { revalidatePath(`/staff/applications/${id}`); revalidatePath(`/portal/applications/${id}`); revalidatePath("/staff"); };
const clientLink = (id: string) => `/portal/applications/${id}`;

/** Verify or reject one checklist item. A rejection needs a reason the client will see. */
export async function reviewDocument(_: CaseState, fd: FormData): Promise<CaseState> {
  const { user, app } = await loadCase(str(fd, "applicationId", 64));
  if (!app) return { error: "You can't work on this application." };
  if (app.status === "ON_HOLD") return { error: closedWhy(app.status) };
  const decision = str(fd, "decision", 10);
  const reason = str(fd, "reason", 500);
  if (decision !== "verify" && decision !== "reject") return { error: "Choose verify or reject." };
  if (decision === "reject" && reason.length < 5) return { error: "Tell the client why, so they know what to upload instead." };
  const item = await db.query.checklistItems.findFirst({ where: and(eq(s.checklistItems.id, str(fd, "itemId", 64)), eq(s.checklistItems.applicationId, app.id)), with: { documents: { columns: { id: true } } } });
  if (!item) return { error: "That checklist item no longer exists." };
  if (!item.documents.length) return { error: "Nothing has been uploaded for this item yet." };
  const state = decision === "verify" ? "VERIFIED" : "REJECTED";
  let issued = "";
  await db.transaction(async (tx) => {
    await tx.update(s.checklistItems).set({ state, note: decision === "reject" ? reason : null, reviewedById: user.id, reviewedAt: new Date() }).where(eq(s.checklistItems.id, item.id));
    await logActivity(tx, { actorId: user.id, action: decision === "verify" ? "document.verified" : "document.rejected", entityType: "checklist_item", entityId: item.id, applicationId: app.id,
      summary: `${user.name} ${decision === "verify" ? "verified" : "rejected"} "${item.label}" on ${app.reference}`, changes: { state: [item.state, state], reason: decision === "reject" ? reason : undefined } });
    await notify(tx, { userId: app.clientId, title: decision === "verify" ? (app.visaStage ? "Document valid" : "Document verified") : (app.visaStage ? "Document invalid: please correct it" : "Document needs re-uploading"), body: decision === "verify" ? `${item.label} (${app.reference}) was accepted.` : `${item.label} (${app.reference}): ${reason}`, link: clientLink(app.id), section: app.visaStage ? "visa" : undefined, applicationId: app.id });
    // Visa workflow: when the last required document is confirmed valid, the visa form goes out by itself.
    if (decision === "verify") issued = await issueVisaFormIfReady(tx, app.id, null);
  });
  if (decision === "reject") await emailUser(app.clientId, `Please re-upload: ${item.label}`, `Your consultant checked "${item.label}" for application ${app.reference} and needs a new copy.\n\nReason: ${reason}`, clientLink(app.id));
  refresh(app.id);
  return { ok: decision === "verify" ? `${item.label} verified.${issued === "ISSUED" ? " All required documents are valid: the visa form was sent to the client." : issued === "NO_FORM" ? " All required documents are valid, but no visa form is set up for this category and destination yet; Admin has been told." : ""}` : `${item.label} rejected; the client has been told why.` };
}

/** Ask the client for a document that isn't on the checklist yet. */
export async function requestDocument(_: CaseState, fd: FormData): Promise<CaseState> {
  const { user, app } = await loadCase(str(fd, "applicationId", 64));
  if (!app) return { error: "You can't work on this application." };
  if (app.status !== "ACTIVE") return { error: closedWhy(app.status) };
  const docLabel = str(fd, "label", 150), note = str(fd, "note", 500), mandatory = fd.get("mandatory") === "on";
  if (docLabel.length < 3) return { error: "Name the document you need." };
  const [{ top }] = await db.select({ top: max(s.checklistItems.sortOrder) }).from(s.checklistItems).where(eq(s.checklistItems.applicationId, app.id));
  await db.transaction(async (tx) => {
    const [item] = await tx.insert(s.checklistItems).values({ applicationId: app.id, label: docLabel, mandatory, note: note || null, state: "REQUESTED", requestedById: user.id, sortOrder: (top ?? 0) + 1 }).returning({ id: s.checklistItems.id });
    await logActivity(tx, { actorId: user.id, action: "document.requested", entityType: "checklist_item", entityId: item.id, applicationId: app.id, summary: `${user.name} requested "${docLabel}" on ${app.reference}` });
    await notify(tx, { userId: app.clientId, title: "Document requested", body: `${docLabel} for ${app.reference}${note ? `: ${note}` : ""}`, link: clientLink(app.id) });
  });
  await emailUser(app.clientId, `Document requested: ${docLabel}`, `Your consultant needs "${docLabel}" for application ${app.reference}.${note ? `\n\n${note}` : ""}\n\nUpload it from your client portal.`, clientLink(app.id));
  refresh(app.id);
  return { ok: `Requested "${docLabel}". The client has been notified.` };
}

/**
 * Changes the application's one current stage and/or status, with an optional message to the client.
 * Allowed changes are decided by checkChange() (lib/app-status) against the row locked inside the transaction,
 * so two people changing it at once can't leave it in a mixed state; the database also refuses a Completed stage
 * without the Completed status (and the reverse). Every change is added to the history; nothing is overwritten there.
 */
export async function updateProgress(_: CaseState, fd: FormData): Promise<CaseState> {
  const { user, app } = await loadCase(str(fd, "applicationId", 64));
  if (!app) return { error: "You can't work on this application." };
  const want = { stage: str(fd, "stage", 40), status: str(fd, "status", 40) };
  const message = str(fd, "message", 2000), reason = str(fd, "reason", 500);
  const seen = { stage: str(fd, "fromStage", 40), status: str(fd, "fromStatus", 40) }; // what the form showed
  // A refund hold explains itself better than "someone else changed it".
  const stale = (cur: { stage: string; status: string }) => cur.status === "ON_HOLD" ? { error: closedWhy("ON_HOLD") } : (seen.stage && seen.stage !== cur.stage) || (seen.status && seen.status !== cur.status)
    ? { error: `Someone else changed this application while you were editing: it is now ${label(cur.status).toLowerCase()} at ${STAGE_LABEL[cur.stage]}. Reload the page and try again.` } : null;
  const was = stale(app); if (was) return was;
  const pre = checkChange({ ...app, visaFlow: !!app.visaStage }, want, user, reason);
  if ("error" in pre) return pre;
  const out = await db.transaction(async (tx): Promise<{ error: string } | { change: Change }> => {
    const [cur] = await tx.select({ stage: s.applications.stage, status: s.applications.status, closedReason: s.applications.closedReason, visaStage: s.applications.visaStage, completedAt: s.applications.completedAt })
      .from(s.applications).where(eq(s.applications.id, app.id)).for("update");
    const moved = stale(cur); if (moved) return moved;
    const c = checkChange({ ...cur, visaFlow: !!cur.visaStage }, want, user, reason);
    if ("error" in c) return c;
    // Visa workflow: stages move through the visa steps (documents, form, payment, appointment, embassy, decision).
    // Here the application can only be closed (not eligible, withdrawn), resumed, or (administrator) corrected.
    if (cur.visaStage && !["STOP", "RESUME", "CORRECT_STOP"].includes(c.kind)) return { error: "This visa application follows the visa workflow: use the Visa processing panel to move it on. Here you can only close it as not eligible or withdrawn, or resume it." };
    if (cur.visaStage && c.kind === "STOP" && c.status === "UNSUCCESSFUL") return { error: "An unsuccessful visa application is recorded from the visa decision, in the Visa processing panel." };
    if (c.kind === "STOP" && message.length < 5) return { error: "Explain the decision to the client in the message box." };
    // Stage locks: re-check payments and the contract for a forward move or completion.
    const forward = c.kind === "COMPLETE" || (c.kind === "MOVE" && STAGES.indexOf(c.stage as (typeof STAGES)[number]) > STAGES.indexOf(cur.stage as (typeof STAGES)[number]));
    if (forward) { const why = stageBlock(c.stage, c.kind === "COMPLETE", (await factsFor(tx, app.id)).gate); if (why) return { error: why }; }
    // The completion date starts the refund and reapplication waiting periods: set on completing, cleared when an
    // administrator reopens or corrects a completion (the old date stays in the history).
    const completedAt = c.kind === "COMPLETE" ? new Date() : c.kind === "REOPEN" || c.kind === "CORRECT_COMPLETED" ? null : cur.completedAt;
    await tx.update(s.applications).set({ stage: c.stage as (typeof STAGES)[number], status: c.status as "ACTIVE", completedAt }).where(eq(s.applications.id, app.id));
    // In the same transaction: the history entry, the client's message and notifications.
    const what = describe(c);
    if (message) await tx.insert(s.applicationUpdates).values({ applicationId: app.id, authorId: user.id, body: message, visibility: "CLIENT" });
    if (c.status !== "ACTIVE") await resolveNotices(tx, { kinds: ["AWAITING_ASSIGNMENT", "NEW_CLIENT_AVAILABLE"], applicationId: app.id }); // closed: nobody will be assigned
    const iso = (d: Date | null) => d?.toISOString() ?? null;
    await logActivity(tx, { actorId: user.id, action: c.kind === "RESUME" ? "application.resumed" : c.kind === "REOPEN" ? "application.reopened" : c.kind.startsWith("CORRECT") ? "application.status_corrected" : "application.progress",
      entityType: "application", entityId: app.id, applicationId: app.id,
      summary: `${user.name} ${what}: ${app.reference}${reason ? ` (reason: ${reason})` : ""}`,
      changes: { stage: [cur.stage, c.stage], status: [cur.status, c.status], ...(iso(cur.completedAt) !== iso(completedAt) ? { completedAt: [iso(cur.completedAt), iso(completedAt)] } : {}) } });
    await notify(tx, { userId: app.clientId, title: "Application updated", body: `${app.reference} ${what}.`, link: clientLink(app.id) });
    if (c.status === "ACTIVE") {
      // A stage condition may now be met (instalment payable at this stage); invoice it, and only it.
      await activateDue(tx, app.id, user.id);
      if (c.stage === "INITIAL_PAYMENT" && cur.stage !== "INITIAL_PAYMENT" && !planConfirmed(app.feePlan as FeePlan | null))
        await notify(tx, { role: "FINANCE", title: "Instalment schedule to confirm", body: `${app.reference} reached ${STAGE_LABEL.INITIAL_PAYMENT}. Confirm the schedule to issue the first invoice.`, link: `/staff/applications/${app.id}#schedule` });
    }
    return { change: c };
  });
  if ("error" in out) return out;
  const what = describe(out.change);
  await emailUser(app.clientId, `Update on ${app.reference}`, `Your application ${app.reference} has been ${what}.${message ? `\n\nMessage from your consultant:\n${message}` : ""}`, clientLink(app.id));
  refresh(app.id);
  return { ok: `Application ${what}.` };
}

/** Post a client-visible update or an internal note (internal notes are never shown or sent to the client). */
export async function postUpdate(_: CaseState, fd: FormData): Promise<CaseState> {
  const { user, app } = await loadCase(str(fd, "applicationId", 64));
  if (!app) return { error: "You can't work on this application." };
  const body = str(fd, "body", 4000);
  const visibility = fd.get("visibility") === "INTERNAL" ? "INTERNAL" : "CLIENT";
  if (body.length < 2) return { error: "Write a message first." };
  await db.transaction(async (tx) => {
    const [u] = await tx.insert(s.applicationUpdates).values({ applicationId: app.id, authorId: user.id, body, visibility }).returning({ id: s.applicationUpdates.id });
    await logActivity(tx, { actorId: user.id, action: visibility === "INTERNAL" ? "note.internal" : "update.client", entityType: "application_update", entityId: u.id, applicationId: app.id,
      summary: `${user.name} ${visibility === "INTERNAL" ? "added an internal note to" : "posted an update on"} ${app.reference}` });
    if (visibility === "CLIENT") await notify(tx, { userId: app.clientId, title: "New update from your consultant", body: `${app.reference}: ${body.slice(0, 140)}`, link: clientLink(app.id) });
  });
  if (visibility === "CLIENT") await emailUser(app.clientId, `New update on ${app.reference}`, body, clientLink(app.id));
  refresh(app.id);
  return { ok: visibility === "INTERNAL" ? "Internal note saved. Only staff can see it." : "Update posted. The client has been notified." };
}

/** Admin corrects a completed application's completion date; refund and reapplication dates follow it. */
export async function correctCompletionDate(_: CaseState, fd: FormData): Promise<CaseState> {
  const user = await requireUser(["ADMIN"]);
  const app = await db.query.applications.findFirst({ where: eq(s.applications.id, str(fd, "applicationId", 64)) });
  if (!app) return { error: "Application not found." };
  if (app.status !== "COMPLETED") return { error: "Only a completed application has a completion date." };
  const raw = str(fd, "completedOn", 10), reason = str(fd, "reason", 300);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T12:00:00+02:00`) : null;
  if (!d || +d > Date.now() + 86_400_000) return { error: "Enter the real completion date (not in the future)." };
  if (+d < +app.createdAt - 365 * 86_400_000 * 5) return { error: "That date is too far in the past." };
  if (reason.length < 5) return { error: "Give the reason for the correction." };
  await db.transaction(async (tx) => {
    await tx.update(s.applications).set({ completedAt: d }).where(eq(s.applications.id, app.id));
    await logActivity(tx, { actorId: user.id, action: "application.completion_date_corrected", entityType: "application", entityId: app.id, applicationId: app.id,
      summary: `${user.name} corrected the completion date of ${app.reference} from ${app.completedAt?.toLocaleDateString("en-GB") ?? "not set"} to ${d.toLocaleDateString("en-GB")}: ${reason}. Refund and reapplication dates were recalculated.`,
      changes: { completedAt: [app.completedAt?.toISOString() ?? null, d.toISOString()] } });
    await notify(tx, { userId: app.clientId, title: "Refund and reapplication dates updated", body: `${app.reference}: the completion date was corrected to ${d.toLocaleDateString("en-GB")}, so the dates when you can request a refund or reapply changed.`, link: `/portal/applications/${app.id}#after-completion`, section: "refunds" });
  });
  refresh(app.id);
  return { ok: "Completion date corrected; eligibility dates recalculated." };
}

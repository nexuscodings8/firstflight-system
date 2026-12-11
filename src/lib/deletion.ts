import "server-only";
// Permanent deletion by an administrator, only where nothing that must be kept depends on the record: no money,
// no signed contract, no accounting entry, no work done for another client. Everything else is deactivated,
// closed or archived instead (those options already exist). The database refuses a deletion that would break a link
// in any case; these checks give the reason in words first. Every deletion is recorded in the activity history.
import { and, count, eq, inArray, isNotNull, ne, or, type SQL } from "drizzle-orm";
import type { MySqlTable } from "drizzle-orm/mysql-core";
import { db, schema as s } from "@/db";
import { isForeignKey } from "@/db/mariadb-compat";
import { logActivity } from "./activity";
import { deleteStored } from "./storage";

const n = async (table: MySqlTable, where: SQL | undefined) => Number((await db.select({ n: count() }).from(table).where(where))[0]?.n ?? 0);
const plural = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/** What stops a person's account from being deleted (empty = it can be deleted). */
export async function userBlockers(userId: string): Promise<string[]> {
  const out: string[] = [];
  const add = (k: number, one: string, many?: string) => { if (k) out.push(plural(k, one, many)); };
  add(await n(s.applications, or(eq(s.applications.clientId, userId), eq(s.applications.consultantId, userId), eq(s.applications.servedById, userId))), "application");
  add(await n(s.invoices, eq(s.invoices.createdById, userId)), "invoice issued");
  add(await n(s.payments, eq(s.payments.recordedById, userId)), "payment recorded");
  add(await n(s.paymentSubmissions, or(eq(s.paymentSubmissions.submittedById, userId), eq(s.paymentSubmissions.reviewedById, userId))), "payment submission");
  add(await n(s.refundRequests, or(eq(s.refundRequests.clientId, userId), eq(s.refundRequests.createdById, userId), eq(s.refundRequests.decidedById, userId), eq(s.refundRequests.processedById, userId))), "refund request");
  add(await n(s.amendmentRequests, or(eq(s.amendmentRequests.clientId, userId), eq(s.amendmentRequests.createdById, userId), eq(s.amendmentRequests.decidedById, userId))), "service amendment");
  add(await n(s.loanRequests, or(eq(s.loanRequests.clientId, userId), eq(s.loanRequests.decidedById, userId))), "loan request");
  add(await n(s.commissions, or(eq(s.commissions.consultantId, userId), eq(s.commissions.clientId, userId))), "commission");
  add(await n(s.journalEntries, or(eq(s.journalEntries.clientId, userId), eq(s.journalEntries.recordedById, userId))), "accounting entry", "accounting entries");
  add(await n(s.contracts, or(eq(s.contracts.signedById, userId), eq(s.contracts.uploadedById, userId))), "contract");
  add(await n(s.documents, eq(s.documents.uploadedById, userId)), "uploaded document");
  // The ID card issued automatically to a staff account that was never activated goes with it; a card of someone
  // who has started working is kept.
  const [act] = await db.select({ at: s.users.activatedAt }).from(s.users).where(eq(s.users.id, userId));
  if (act?.at) add(await n(s.employeeCards, eq(s.employeeCards.userId, userId)), "employee ID card");
  add(await n(s.messages, eq(s.messages.authorId, userId)), "message written");
  return out;
}

/** What stops an application from being deleted (empty = it can be deleted). */
export async function applicationBlockers(applicationId: string): Promise<string[]> {
  const out: string[] = [];
  const add = (k: number, one: string, many?: string) => { if (k) out.push(plural(k, one, many)); };
  add(await n(s.invoices, eq(s.invoices.applicationId, applicationId)), "invoice");
  add(await n(s.paymentSubmissions, eq(s.paymentSubmissions.applicationId, applicationId)), "payment submission");
  add(await n(s.historicalPayments, eq(s.historicalPayments.applicationId, applicationId)), "earlier payment");
  add(await n(s.loanRequests, eq(s.loanRequests.applicationId, applicationId)), "loan request");
  add(await n(s.refundRequests, eq(s.refundRequests.applicationId, applicationId)), "refund request");
  add(await n(s.amendmentRequests, eq(s.amendmentRequests.applicationId, applicationId)), "service amendment");
  add(await n(s.commissions, eq(s.commissions.applicationId, applicationId)), "commission");
  add(await n(s.journalEntries, eq(s.journalEntries.applicationId, applicationId)), "accounting entry", "accounting entries");
  add(await n(s.contracts, eq(s.contracts.applicationId, applicationId)), "signed contract");
  return out;
}

/** Removes stored files that no record points to any more (after the deletion is committed). */
async function removeFiles(keys: (string | null | undefined)[]) {
  for (const k of new Set(keys.filter((x): x is string => !!x))) await deleteStored(k);
}

type Admin = { id: string; name: string };

/**
 * Deletes a person's account. Their history lines stay (with their name in the text); the links from history,
 * email records and enquiries to the account are cleared. Sessions, sign-in links, notifications and permissions go
 * with the account.
 */
export async function deleteUser(userId: string, admin: Admin): Promise<{ ok: string } | { error: string }> {
  const [u] = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, role: s.users.role }).from(s.users).where(eq(s.users.id, userId));
  if (!u) return { error: "This account no longer exists." };
  if (u.id === admin.id) return { error: "You can't delete your own account." };
  if (u.role === "ADMIN") {
    const others = await n(s.users, and(eq(s.users.role, "ADMIN"), eq(s.users.active, true), ne(s.users.id, u.id)));
    if (!others) return { error: "This is the only active administrator, so it can't be deleted." };
  }
  const blockers = await userBlockers(u.id);
  if (blockers.length) return { error: `${u.name} can't be deleted: the account has ${blockers.join(", ")}, which must be kept. Deactivate the account instead.` };
  try {
    await db.transaction(async (tx) => {
      await tx.update(s.activities).set({ actorId: null }).where(eq(s.activities.actorId, u.id));
      await tx.update(s.emailLog).set({ clientId: null }).where(eq(s.emailLog.clientId, u.id));
      await tx.update(s.emailLog).set({ sentById: null }).where(eq(s.emailLog.sentById, u.id));
      await tx.update(s.enquiries).set({ clientId: null }).where(eq(s.enquiries.clientId, u.id));
      await tx.update(s.enquiries).set({ assignedToId: null }).where(eq(s.enquiries.assignedToId, u.id));
      await tx.update(s.employeeCards).set({ issuedById: null }).where(eq(s.employeeCards.issuedById, u.id));
      await tx.delete(s.employeeCards).where(eq(s.employeeCards.userId, u.id)); // only an unused card gets this far
      await tx.delete(s.users).where(eq(s.users.id, u.id));
      await logActivity(tx, { actorId: admin.id, action: "user.deleted", entityType: "user", entityId: u.id, summary: `${admin.name} permanently deleted the ${u.role.toLowerCase().replace("_", " ")} account of ${u.name} (${u.email})` });
    });
  } catch (e) {
    if (isForeignKey(e)) return { error: `${u.name} can't be deleted: other records still refer to this account (for example settings or content they edited). Deactivate the account instead.` };
    throw e;
  }
  return { ok: `${u.name}'s account was permanently deleted.` };
}

/**
 * Deletes an application with no money, contract or accounting attached (for example a duplicate or a test).
 * Its checklist, documents, updates, appointments, messages and files go with it; history lines stay.
 */
export async function deleteApplication(applicationId: string, admin: Admin): Promise<{ ok: string; reference: string } | { error: string }> {
  const [a] = await db.select({ id: s.applications.id, reference: s.applications.reference, clientId: s.applications.clientId }).from(s.applications).where(eq(s.applications.id, applicationId));
  if (!a) return { error: "This application no longer exists." };
  const blockers = await applicationBlockers(a.id);
  if (blockers.length) return { error: `${a.reference} can't be deleted: it has ${blockers.join(", ")}, which must be kept. Close it as withdrawn instead.` };
  const [client] = await db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, a.clientId));
  // Files to remove once the records are gone.
  const docs = await db.select({ k: s.documents.storageKey }).from(s.documents).where(eq(s.documents.applicationId, a.id));
  const cases = await db.select({ k: s.caseFiles.storageKey }).from(s.caseFiles).where(eq(s.caseFiles.applicationId, a.id));
  // Only the client's own uploads: a visa form response points to the official form's template file, which is
  // shared with the visa form itself and every other application, so it is never removed here.
  const forms = await db.select({ f: s.visaFormResponses.files }).from(s.visaFormResponses).where(and(eq(s.visaFormResponses.applicationId, a.id), isNotNull(s.visaFormResponses.id)));
  const keys = [...docs.map((d) => d.k), ...cases.map((c) => c.k), ...forms.flatMap((f) => Object.values(f.f ?? {}).map((x) => x.key))];
  try {
    await db.transaction(async (tx) => {
      await tx.delete(s.applications).where(eq(s.applications.id, a.id));
      await logActivity(tx, { actorId: admin.id, action: "application.deleted", entityType: "application", entityId: a.id, summary: `${admin.name} permanently deleted application ${a.reference} of ${client?.name ?? "a client"}` });
    });
  } catch (e) {
    if (isForeignKey(e)) return { error: `${a.reference} can't be deleted: other records still refer to it. Close it as withdrawn instead.` };
    throw e;
  }
  await removeFiles(keys);
  return { ok: `Application ${a.reference} was permanently deleted.`, reference: a.reference };
}

/** Deletes enquiries (for example spam from the public form). */
export async function deleteEnquiries(ids: string[], admin: Admin) {
  if (!ids.length) return 0;
  const rows = await db.select({ id: s.enquiries.id, name: s.enquiries.name, email: s.enquiries.email }).from(s.enquiries).where(inArray(s.enquiries.id, ids));
  await db.transaction(async (tx) => {
    await tx.delete(s.enquiries).where(inArray(s.enquiries.id, rows.map((r) => r.id)));
    for (const r of rows) await logActivity(tx, { actorId: admin.id, action: "enquiry.deleted", entityType: "enquiry", entityId: r.id, summary: `${admin.name} deleted the enquiry from ${r.name} (${r.email})` });
  });
  return rows.length;
}

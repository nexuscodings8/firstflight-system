"use server";
// Departmental emails: Finance writes to clients from finance@, administrators write official mail from admin@.
import { randomUUID } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema as s } from "@/db";
import type { EmailAttachmentRef } from "@/db/schema";
import { requireUser } from "@/lib/auth";
import { canUseDepartment, retryDepartmentEmail, sendDepartmentEmail, type Dept } from "@/lib/department-email";
import { render } from "@/lib/email-settings";
import { DEPARTMENT_LABEL, departmentSender } from "@/lib/mailer";
import { isErr, storeUpload } from "@/lib/upload";

export type EmailState = { ok?: string; error?: string } | undefined;
const str = (fd: FormData, k: string, n = 500) => String(fd.get(k) ?? "").trim().slice(0, n);
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const MAX_UPLOADS = 3;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // one submission (the server accepts 12 MB per request)

/** Checks and stores the uploaded files (PDF, JPG, PNG or Word). */
async function uploads(fd: FormData): Promise<EmailAttachmentRef[] | { error: string }> {
  const list = fd.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (list.length > MAX_UPLOADS) return { error: `Attach at most ${MAX_UPLOADS} files.` };
  if (list.reduce((n, f) => n + f.size, 0) > MAX_UPLOAD_BYTES) return { error: "The files together must be under 10 MB." };
  const out: EmailAttachmentRef[] = [];
  for (const f of list) {
    const u = await storeUpload(f, { required: false, label: f.name || "the file" });
    if (isErr(u)) return u;
    if (u) out.push({ kind: "UPLOAD", id: u.key, name: u.name, mime: u.mime });
  }
  return out;
}

function message(dept: Dept, r: Awaited<ReturnType<typeof sendDepartmentEmail>>, to: string): EmailState {
  if ("error" in r && !("id" in r)) return { error: r.error };
  if (!("id" in r)) return { error: "Unknown error." };
  if (r.duplicate) return r.status === "SENT" ? { ok: `Already sent to ${to}: this form was submitted twice, so it was sent only once.` } : { error: `This form was already submitted (status: ${r.status}). Nothing was sent again.` };
  if (r.status === "SENT") return { ok: `Sent from ${departmentSender(dept).address} to ${to}. The mail server accepted it; replies go to the ${DEPARTMENT_LABEL[dept]} inbox.` };
  return { error: `Not sent: ${r.error ?? r.status}. It is recorded in the history below, where you can try again.` };
}

/** Finance (and administrators) email one client, from finance@, with that client's invoices or receipts if wanted. */
export async function sendFinanceEmail(_: EmailState, fd: FormData): Promise<EmailState> {
  const me = await requireUser(["FINANCE", "ADMIN"]);
  const clientId = str(fd, "clientId", 36);
  const [client] = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email }).from(s.users).where(and(eq(s.users.id, clientId), eq(s.users.role, "CLIENT")));
  if (!client) return { error: "Choose a client first." };
  const subject = str(fd, "subject", 200), body = str(fd, "body", 8000), key = str(fd, "key", 64);
  if (!subject) return { error: "Enter a subject." };
  if (!body) return { error: "Write the message." };
  if (!/^[\w-]{20,64}$/.test(key)) return { error: "Please reload the page and try again." };
  const vars = { client_name: client.name };
  const refs: EmailAttachmentRef[] = [
    ...fd.getAll("invoice").map((v) => ({ kind: "INVOICE" as const, id: String(v).slice(0, 36), name: "invoice" })),
    ...fd.getAll("receipt").map((v) => ({ kind: "RECEIPT" as const, id: String(v).slice(0, 36), name: "receipt" })),
  ];
  const up = await uploads(fd);
  if ("error" in up) return up;
  const r = await sendDepartmentEmail({ department: "FINANCE", to: client.email, clientId: client.id, subject: render(subject, vars), body: render(body, vars), refs: [...refs, ...up], sentById: me.id, key });
  revalidatePath("/staff/finance/emails");
  return message("FINANCE", r, client.email);
}

/** Administrators send official mail from admin@ to a person in the system or to any address. */
export async function sendAdminEmail(_: EmailState, fd: FormData): Promise<EmailState> {
  const me = await requireUser(["ADMIN"]);
  const to = str(fd, "to", 200).toLowerCase(), subject = str(fd, "subject", 200), body = str(fd, "body", 8000), key = str(fd, "key", 64);
  if (!EMAIL.test(to)) return { error: "Enter one valid email address." };
  if (!subject) return { error: "Enter a subject." };
  if (!body) return { error: "Write the message." };
  if (!/^[\w-]{20,64}$/.test(key)) return { error: "Please reload the page and try again." };
  const [person] = await db.select({ id: s.users.id, name: s.users.name, role: s.users.role }).from(s.users).where(eq(s.users.email, to));
  const vars = { name: person?.name ?? "Sir or Madam", client_name: person?.name ?? "Sir or Madam" };
  const up = await uploads(fd);
  if ("error" in up) return up;
  const r = await sendDepartmentEmail({ department: "ADMIN", to, clientId: person?.role === "CLIENT" ? person.id : null, subject: render(subject, vars), body: render(body, vars), refs: up, sentById: me.id, key });
  revalidatePath("/staff/admin-email");
  return message("ADMIN", r, to);
}

export async function retryEmail(_: EmailState, fd: FormData): Promise<EmailState> {
  const me = await requireUser(["FINANCE", "ADMIN"]);
  const r = await retryDepartmentEmail(str(fd, "id", 36), me);
  revalidatePath("/staff/finance/emails");
  revalidatePath("/staff/admin-email");
  if (!("id" in r)) return { error: r.error };
  return r.status === "SENT" ? { ok: "Sent. The mail server accepted it." } : { error: `Still not sent: ${r.error ?? r.status}` };
}

/** A test from the department's mailbox to the signed-in person's own address: nothing reaches a client. */
export async function sendDepartmentTest(_: EmailState, fd: FormData): Promise<EmailState> {
  const me = await requireUser(["FINANCE", "ADMIN"]);
  const dept = str(fd, "department", 10) as Dept;
  if ((dept !== "FINANCE" && dept !== "ADMIN") || !canUseDepartment(me.role, dept)) return { error: "Not allowed." };
  const [other] = await db.select({ id: s.users.id }).from(s.users).where(and(eq(s.users.email, me.email), ne(s.users.role, "CLIENT")));
  if (!other) return { error: "Your own account has no staff email address." };
  const r = await sendDepartmentEmail({ department: dept, to: me.email, clientId: null, subject: `[TEST] ${DEPARTMENT_LABEL[dept]} email from FIRST FLIGHT`,
    body: `Hello ${me.name},\n\nThis is a test from the ${DEPARTMENT_LABEL[dept]} mailbox. Reply to it: your reply should arrive in the ${DEPARTMENT_LABEL[dept]} inbox (and in Gmail, if that mailbox is linked there).`,
    refs: [], sentById: me.id, key: randomUUID() });
  revalidatePath(dept === "FINANCE" ? "/staff/finance/emails" : "/staff/admin-email");
  return message(dept, r, me.email);
}

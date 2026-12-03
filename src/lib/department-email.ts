import "server-only";
// Emails that a department sends on purpose (Finance to a client, Administration to anyone), from that department's
// own mailbox, with replies going back to it. Ordinary automated messages keep using sendEmail() and the company
// sender: nothing here changes them.
import { and, desc, eq, inArray, ne } from "drizzle-orm";
import { db, schema as s } from "@/db";
import type { EmailAttachmentRef } from "@/db/schema";
import { isDuplicate } from "@/db/mariadb-compat";
import { logActivity } from "./activity";
import { invoicePdf, loadInvoice, loadPayment, receiptPdf } from "./billing-pdf";
import { emailHtml, siteUrl } from "./email";
import { absolute, getEmailSettings, getSupport, supportLines } from "./email-settings";
import { DEPARTMENT_LABEL, deliver, departmentSender, type Attachment, type Department } from "./mailer";
import { readStored } from "./storage";

export type Dept = Exclude<Department, "GENERAL">;
export const MAX_ATTACHMENTS = 6;
export const MAX_TOTAL_BYTES = 15 * 1024 * 1024;

/** Which department emails each role may send and read. Finance: Finance. Administrators: both. */
export const canUseDepartment = (role: string, d: Dept) => role === "ADMIN" || (d === "FINANCE" && role === "FINANCE");

/** Invoices (not cancelled) and receipts of one client, which Finance may attach. */
export async function clientDocuments(clientId: string) {
  const apps = await db.select({ id: s.applications.id, reference: s.applications.reference }).from(s.applications).where(eq(s.applications.clientId, clientId));
  if (!apps.length) return { invoices: [], receipts: [] };
  const ref = new Map(apps.map((a) => [a.id, a.reference]));
  const invoices = await db.select({ id: s.invoices.id, number: s.invoices.number, status: s.invoices.status, amount: s.invoices.amount, currency: s.invoices.currency, applicationId: s.invoices.applicationId, createdAt: s.invoices.createdAt })
    .from(s.invoices).where(and(inArray(s.invoices.applicationId, [...ref.keys()]), ne(s.invoices.status, "VOID"), ne(s.invoices.status, "DRAFT"))).orderBy(desc(s.invoices.createdAt));
  const receipts = invoices.length ? await db.select({ id: s.payments.id, receiptNumber: s.payments.receiptNumber, amount: s.payments.amount, invoiceId: s.payments.invoiceId, paidAt: s.payments.paidAt })
    .from(s.payments).where(inArray(s.payments.invoiceId, invoices.map((i) => i.id))).orderBy(desc(s.payments.paidAt)) : [];
  const cur = new Map(invoices.map((i) => [i.id, i.currency]));
  return {
    invoices: invoices.map((i) => ({ ...i, reference: ref.get(i.applicationId)! })),
    receipts: receipts.map((r) => ({ ...r, currency: cur.get(r.invoiceId)! })),
  };
}

/** Turns stored references back into files. Invoices and receipts must belong to this client: never another's. */
async function files(refs: EmailAttachmentRef[], clientId: string | null): Promise<Attachment[] | { error: string }> {
  const out: Attachment[] = [];
  for (const r of refs) {
    if (r.kind === "INVOICE" || r.kind === "RECEIPT") {
      if (!clientId) return { error: "Invoices and receipts can only be sent to the client they belong to." };
      if (r.kind === "INVOICE") {
        const inv = await loadInvoice(r.id);
        if (!inv || inv.application.clientId !== clientId || inv.status === "VOID" || inv.status === "DRAFT") return { error: "That invoice isn't one of this client's." };
        out.push({ filename: `${inv.number}.pdf`, content: Buffer.from(await invoicePdf(inv)), contentType: "application/pdf" });
      } else {
        const pay = await loadPayment(r.id);
        if (!pay || pay.invoice.application.clientId !== clientId) return { error: "That receipt isn't one of this client's." };
        out.push({ filename: `${pay.receiptNumber}.pdf`, content: Buffer.from(await receiptPdf(pay)), contentType: "application/pdf" });
      }
    } else {
      try { out.push({ filename: r.name, content: await readStored(r.id), contentType: r.mime ?? "application/octet-stream" }); }
      catch { return { error: `The attached file ${r.name} could not be read.` }; }
    }
  }
  if (out.reduce((n, a) => n + a.content.length, 0) > MAX_TOTAL_BYTES) return { error: "The attachments together are larger than 15 MB." };
  return out;
}

function compose(d: Dept, body: string, address: string) {
  const name = DEPARTMENT_LABEL[d];
  return { name, note: `This message was sent by the FIRST FLIGHT LTD ${name}. You can reply to this email: replies go to ${address}.`,
    footer: `--\nFIRST FLIGHT LTD – ${name}\nReplies to this email reach ${address}.` };
}

async function transmit(d: Dept, to: string, subject: string, body: string, attachments: Attachment[]) {
  const snd = departmentSender(d);
  const site = siteUrl();
  const [cfg, sup] = await Promise.all([getEmailSettings(), getSupport()]);
  const c = compose(d, body, snd.replyTo ?? snd.address ?? "");
  const html = emailHtml({ body, button: "", logo: absolute(site, cfg.logoUrl || "/logo-full.png"), contacts: sup, note: c.note });
  const text = `${body}\n\n${c.footer}\n${supportLines(sup).join("\n")}`;
  return deliver({ to, subject, html, text, attachments }, d);
}

export type SendInput = { department: Dept; to: string; clientId: string | null; subject: string; body: string; refs: EmailAttachmentRef[]; sentById: string; key: string };
export type SendResult = { id: string; status: "SENT" | "FAILED" | "SKIPPED" | "SENDING"; error: string | null; duplicate?: boolean } | { error: string };

/**
 * Sends a departmental email once. The form's one-time key makes a repeated submission (double click, browser or
 * network retry) return the first attempt instead of sending again. Every attempt is recorded, with its result.
 */
export async function sendDepartmentEmail(x: SendInput): Promise<SendResult> {
  const snd = departmentSender(x.department);
  if (!snd.ready) return { error: `The ${DEPARTMENT_LABEL[x.department]} email account (${x.department === "FINANCE" ? "finance" : "admin"}@firstflightltd.com) is not connected on the server yet, so nothing was sent.` };
  const att = await files(x.refs, x.clientId);
  if ("error" in att) return att;
  let id: string;
  try {
    const [row] = await db.insert(s.emailLog).values({
      toEmail: x.to, subject: x.subject, body: x.body.slice(0, 8000), status: "SENDING", department: x.department, fromEmail: snd.address, replyTo: snd.replyTo,
      clientId: x.clientId, sentById: x.sentById, attachments: x.refs, idempotencyKey: x.key,
    }).returning({ id: s.emailLog.id });
    id = row.id;
  } catch (e) {
    if (!isDuplicate(e)) throw e;
    const [prev] = await db.select({ id: s.emailLog.id, status: s.emailLog.status, error: s.emailLog.error }).from(s.emailLog).where(eq(s.emailLog.idempotencyKey, x.key));
    return { ...prev, duplicate: true };
  }
  const r = await transmit(x.department, x.to, x.subject, x.body, att);
  await db.update(s.emailLog).set({ status: r.status, error: r.error, messageId: r.messageId ?? null, sentAt: r.status === "SENT" ? new Date() : null }).where(eq(s.emailLog.id, id));
  await logActivity(db, {
    actorId: x.sentById, action: `email.${x.department.toLowerCase()}_${r.status === "SENT" ? "sent" : "failed"}`, entityType: x.clientId ? "user" : "email", entityId: x.clientId ?? id,
    summary: `${DEPARTMENT_LABEL[x.department]} email "${x.subject}" to ${x.to}: ${r.status === "SENT" ? "accepted by the mail server" : `not sent (${r.error ?? r.status})`}`,
  });
  return { id, status: r.status, error: r.error };
}

/** Tries a failed departmental email again, exactly as it was written. Only one retry can run at a time. */
export async function retryDepartmentEmail(id: string, by: { id: string; role: string }): Promise<SendResult> {
  const [row] = await db.select().from(s.emailLog).where(eq(s.emailLog.id, id));
  if (!row || (row.department !== "FINANCE" && row.department !== "ADMIN") || !canUseDepartment(by.role, row.department)) return { error: "Email not found." };
  if (row.status !== "FAILED" && row.status !== "SKIPPED") return { error: row.status === "SENT" ? "This email was already sent." : "This email is being sent." };
  if (!departmentSender(row.department).ready) return { error: `The ${DEPARTMENT_LABEL[row.department]} email account is not connected on the server yet.` };
  const att = await files(row.attachments ?? [], row.clientId);
  if ("error" in att) return att;
  const [res] = (await db.update(s.emailLog).set({ status: "SENDING", error: null }).where(and(eq(s.emailLog.id, id), inArray(s.emailLog.status, ["FAILED", "SKIPPED"])))) as unknown as [{ affectedRows: number }];
  if (!res?.affectedRows) return { error: "This email is already being sent again." };
  const r = await transmit(row.department, row.toEmail, row.subject, row.body ?? "", att);
  await db.update(s.emailLog).set({ status: r.status, error: r.error, messageId: r.messageId ?? null, sentAt: r.status === "SENT" ? new Date() : null }).where(eq(s.emailLog.id, id));
  await logActivity(db, { actorId: by.id, action: `email.${row.department.toLowerCase()}_retry`, entityType: row.clientId ? "user" : "email", entityId: row.clientId ?? id,
    summary: `Retried ${DEPARTMENT_LABEL[row.department]} email "${row.subject}" to ${row.toEmail}: ${r.status === "SENT" ? "accepted by the mail server" : `not sent (${r.error ?? r.status})`}` });
  return { id, status: r.status, error: r.error };
}

/** Departmental emails, newest first: one client's, or the latest of the departments this role may see. */
export async function departmentHistory(depts: Dept[], clientId?: string, limit = 50) {
  const rows = await db.select({
    id: s.emailLog.id, to: s.emailLog.toEmail, subject: s.emailLog.subject, body: s.emailLog.body, status: s.emailLog.status, error: s.emailLog.error,
    department: s.emailLog.department, from: s.emailLog.fromEmail, attachments: s.emailLog.attachments, createdAt: s.emailLog.createdAt, sentAt: s.emailLog.sentAt,
    clientId: s.emailLog.clientId, sentById: s.emailLog.sentById,
  }).from(s.emailLog).where(and(inArray(s.emailLog.department, depts), clientId ? eq(s.emailLog.clientId, clientId) : undefined)).orderBy(desc(s.emailLog.createdAt)).limit(limit);
  const ids = [...new Set(rows.flatMap((r) => [r.clientId, r.sentById]).filter((x): x is string => !!x))];
  const people = ids.length ? await db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, ids)) : [];
  const nm = new Map(people.map((p) => [p.id, p.name]));
  return rows.map((r) => ({ ...r, clientName: r.clientId ? nm.get(r.clientId) ?? null : null, sentBy: r.sentById ? nm.get(r.sentById) ?? null : null }));
}

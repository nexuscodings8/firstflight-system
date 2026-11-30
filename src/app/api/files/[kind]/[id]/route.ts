import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { canViewApplication, canViewDocuments } from "@/lib/permissions";
import { fileResponse } from "@/lib/file-response";

// Private files other than checklist documents: payment proofs, loan papers, contracts, refund forms,
// amendment attachments. Each kind has its own access rule, checked on every request.
export async function GET(req: Request, ctx: { params: Promise<{ kind: string; id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in required", { status: 401 });
  const { kind, id } = await ctx.params;
  const url = new URL(req.url);
  const inline = url.searchParams.get("inline") === "1";
  const nf = new Response("Not found", { status: 404 });
  const appCols = { columns: { id: true, clientId: true, consultantId: true, service: true } } as const;

  if (kind === "staff-photo") {
    // Employee card photos: staff only (a client never sees staff records).
    const u = await db.query.users.findFirst({ where: eq(s.users.id, id), columns: { photoKey: true, photoName: true, photoMime: true } });
    if (user.role === "CLIENT" || !u?.photoKey) return nf;
    return fileResponse(u.photoKey, u.photoName ?? "photo.jpg", u.photoMime ?? "image/jpeg", true);
  }
  if (kind === "expense-receipt") {
    const e = await db.query.expenses.findFirst({ where: eq(s.expenses.id, id) });
    if (!(user.role === "FINANCE" || user.role === "ADMIN") || !e?.receiptKey) return nf;
    return fileResponse(e.receiptKey, e.receiptName ?? "receipt.pdf", e.receiptMime ?? mimeOf(e.receiptName ?? "x.pdf"), inline);
  }
  if (kind === "submission") {
    const x = await db.query.paymentSubmissions.findFirst({ where: eq(s.paymentSubmissions.id, id), with: { application: appCols } });
    const ok = x && (user.role === "FINANCE" || user.role === "ADMIN" || (user.role === "CLIENT" && x.application.clientId === user.id) || (user.role === "CONSULTANT" && (x.submittedById === user.id || x.application.consultantId === user.id)));
    if (!ok) return nf;
    const loan = url.searchParams.get("doc") === "loan";
    const key = loan ? x.loanDocKey : x.proofKey, name = loan ? x.loanDocName : x.proofName;
    if (!key || !name) return nf;
    return fileResponse(key, name, loan ? mimeOf(name) : x.proofMime ?? mimeOf(name), inline);
  }
  if (kind === "contract") {
    const c = await db.query.contracts.findFirst({ where: eq(s.contracts.id, id), with: { application: appCols } });
    if (!c || !(canViewDocuments(user, c.application) || user.role === "FINANCE")) return nf;
    return fileResponse(c.storageKey, c.fileName, c.mimeType, inline);
  }
  if (kind === "refund") {
    const r = await db.query.refundRequests.findFirst({ where: eq(s.refundRequests.id, id), with: { application: appCols } });
    if (!r?.formKey || !(canViewApplication(user, r.application))) return nf;
    return fileResponse(r.formKey, r.formName ?? "refund-form.pdf", mimeOf(r.formName ?? "x.pdf"), inline);
  }
  if (kind === "refund-signed" || kind === "refund-doc") {
    // The client's signed refund form and supporting documents carry payout details: the client, Finance and
    // administrators only.
    const r = await db.query.refundRequests.findFirst({ where: eq(s.refundRequests.id, id) });
    if (!r || !(user.role === "FINANCE" || user.role === "ADMIN" || (user.role === "CLIENT" && r.clientId === user.id))) return nf;
    if (kind === "refund-signed") return r.signedFormKey ? fileResponse(r.signedFormKey, r.signedFormName ?? "signed-refund-form.pdf", mimeOf(r.signedFormName ?? "x.pdf"), inline) : nf;
    const d = (r.supportingDocs ?? [])[Number(url.searchParams.get("i"))];
    return d ? fileResponse(d.key, d.name, d.mime || mimeOf(d.name), inline) : nf;
  }
  if (kind === "amendment") {
    const a = await db.query.amendmentRequests.findFirst({ where: eq(s.amendmentRequests.id, id), with: { application: appCols } });
    if (!a?.attachmentKey || !canViewApplication(user, a.application)) return nf;
    return fileResponse(a.attachmentKey, a.attachmentName ?? "attachment.pdf", mimeOf(a.attachmentName ?? "x.pdf"), inline);
  }
  if (kind === "case") {
    // Offer letters, visas and documents from before the platform. Payment evidence is Finance/Admin only.
    const f = await db.query.caseFiles.findFirst({ where: eq(s.caseFiles.id, id), with: { application: appCols } });
    if (!f || !canViewApplication(user, f.application)) return nf;
    if (f.kind === "PAYMENT_EVIDENCE" && user.role !== "FINANCE" && user.role !== "ADMIN") return nf;
    if (f.kind === "FINAL_DOC" && user.role === "CLIENT" && f.status === "UPLOADED") return nf; // not shared yet
    return fileResponse(f.storageKey, f.fileName, f.mimeType, inline);
  }
  if (kind === "visa-form" || kind === "visa-template") {
    // A client's visa form attachments and the official form sent with it: the client, their consultant, Finance and administrators.
    const r = await db.query.visaFormResponses.findFirst({ where: eq(s.visaFormResponses.id, id), with: { application: appCols } });
    if (!r || !(canViewApplication(user, r.application) || user.role === "FINANCE")) return nf;
    if (kind === "visa-template") return r.templateKey ? fileResponse(r.templateKey, r.templateName ?? "visa-form.pdf", r.templateMime ?? mimeOf(r.templateName ?? "x.pdf"), inline) : nf;
    const f = r.files[url.searchParams.get("f") ?? ""];
    return f ? fileResponse(f.key, f.name, f.mime, inline) : nf;
  }
  if (kind === "visa-form-file") {
    // The official form uploaded with a visa form template (staff only; clients get it with their own form).
    const f = await db.query.visaForms.findFirst({ where: eq(s.visaForms.id, id) });
    if (!f?.templateKey || user.role === "CLIENT") return nf;
    return fileResponse(f.templateKey, f.templateName ?? "visa-form.pdf", f.templateMime ?? mimeOf(f.templateName ?? "x.pdf"), inline);
  }
  if (kind === "loan") {
    const l = await db.query.loanRequests.findFirst({ where: eq(s.loanRequests.id, id), with: { application: appCols } });
    if (!l?.docKey || !(user.role === "FINANCE" || user.role === "ADMIN" || (user.role === "CLIENT" && l.application.clientId === user.id))) return nf;
    return fileResponse(l.docKey, l.docName ?? "loan.pdf", l.docMime ?? mimeOf(l.docName ?? "x.pdf"), inline);
  }
  return nf;
}

function mimeOf(name: string) {
  const ext = name.split(".").pop()?.toLowerCase();
  return ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : ext === "doc" ? "application/msword" : "application/octet-stream";
}

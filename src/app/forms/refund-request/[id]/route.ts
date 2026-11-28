import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { Pdf, pdfResponse } from "@/lib/pdf";
import { money, date } from "@/lib/format";

// The refund form for one accepted request, filled in with what FIRST FLIGHT already knows. The client prints it,
// completes the payout details, signs it and uploads it. Only the client, Finance and administrators can open it.
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in required", { status: 401 });
  const { id } = await ctx.params;
  const r = await db.query.refundRequests.findFirst({ where: eq(s.refundRequests.id, id), with: { client: { columns: { name: true, email: true, phone: true } }, application: { columns: { reference: true } } } });
  if (!r || r.kind !== "REFUND" || !(user.role === "FINANCE" || user.role === "ADMIN" || (user.role === "CLIENT" && r.clientId === user.id))) return new Response("Not found", { status: 404 });
  const p = await Pdf.create("REFUND FORM", r.reference);
  await p.text("Refund form", { size: 14, bold: true, gap: 6 });
  await p.text("Your refund request was accepted. Check the details below, fill in how you want to be paid, sign the form and upload it in your client portal (Refund requests). Acceptance is not a payment: FIRST FLIGHT confirms the final amount, any deductions and the payment dates after reviewing this form.", { color: "muted", size: 9, gap: 10 });
  await p.pairs([
    ["Request", r.reference], ["Application", r.application.reference], ["Client", r.client.name], ["Email", r.client.email], ["Phone", r.client.phone ?? "-"],
    ["Submitted", date(r.createdAt)], ["Accepted", r.initialDecidedAt ? date(r.initialDecidedAt) : "-"],
    ["Total of approved payments", money(r.amountPaid, r.currency ?? "USD") ?? "-"], ["Reason given", r.reason],
  ]);
  const field = async (label: string) => { await p.text(label, { size: 9, color: "muted", gap: 0 }); await p.text("_______________________________________________________________________________", { gap: 6 }); };
  await p.text("Refund by:   [  ] Mobile money      [  ] Bank transfer", { gap: 8 });
  for (const f of ["Name on the account", "Mobile money number, or bank name and account number", "Branch / SWIFT (bank transfer only)"]) await field(f);
  await p.text("I confirm that the information above is correct and that the account given is mine. I understand that FIRST FLIGHT may deduct costs already incurred under my signed service contract, with each deduction and its reason shown to me, and that my application's remaining process is closed.", { size: 9, gap: 14 });
  await p.signatureBox("Client signature and date");
  await p.text(`For office use: ${r.reference} · received by ____________________ date ____________`, { size: 8, color: "muted" });
  return pdfResponse(await p.bytes(), `${r.reference}-refund-form.pdf`);
}

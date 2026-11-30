import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { Pdf, pdfResponse } from "@/lib/pdf";
import { money, date } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/finance";

// Refund confirmation, issued only once Finance has recorded every scheduled refund payment.
export async function GET(_: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in required", { status: 401 });
  const { id } = await ctx.params;
  const r = await db.query.refundRequests.findFirst({ where: eq(s.refundRequests.id, id), with: { client: { columns: { name: true, email: true } }, application: { columns: { reference: true } } } });
  if (!r || r.kind !== "REFUND" || !(user.role === "FINANCE" || user.role === "ADMIN" || (user.role === "CLIENT" && r.clientId === user.id))) return new Response("Not found", { status: 404 });
  if (r.state !== "COMPLETED" || !r.receiptNumber) return new Response("The refund confirmation is issued when the refund is completed.", { status: 409 });
  const c = r.currency ?? "USD";
  const p = await Pdf.create("REFUND CONFIRMATION", r.receiptNumber);
  await p.text("Refund confirmation", { size: 14, bold: true, gap: 6 });
  await p.pairs([["Confirmation", r.receiptNumber], ["Refund request", r.reference], ["Application", r.application.reference], ["Client", `${r.client.name} (${r.client.email})`], ["Completed", r.paidAt ? date(r.paidAt) : "-"]]);
  await p.text("Amount", { bold: true, gap: 4 });
  await p.table(["Item", "Amount"], [["Total of approved payments", money(r.amountPaid, c)], ...(r.deductions ?? []).map((d) => [`Deduction: ${d.reason}`, `- ${money(d.amount, c)}`]), ["Total deductions", `- ${money(r.totalDeductions ?? "0", c)}`], ["Refunded", money(r.finalAmount, c)]], [0.72, 0.28]);
  await p.text("Payments made", { bold: true, gap: 4 });
  await p.table(["Date", "Method", "Reference", "Amount"], (r.paymentSchedule ?? []).map((x) => [x.paidAt ?? "-", x.method ? PAYMENT_METHOD_LABEL[x.method as keyof typeof PAYMENT_METHOD_LABEL] ?? x.method : "-", x.reference ?? "-", money(x.amount, c)]), [0.18, 0.24, 0.34, 0.24]);
  await p.text("This confirms that FIRST FLIGHT BEST TRAVEL SOLUTION LTD has paid the refund above.", { size: 9, color: "muted" });
  return pdfResponse(await p.bytes(), `${r.receiptNumber}.pdf`);
}

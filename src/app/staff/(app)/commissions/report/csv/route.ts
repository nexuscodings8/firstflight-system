import { getCurrentUser } from "@/lib/auth";
import { fromC, STATUS_LABEL } from "@/lib/commission-calc";
import { commissionReport } from "@/lib/commission-report";

const valid = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
// Numbers stay numbers; any text a spreadsheet could run as a formula (=, +, -, @, tab, return) gets a leading '.
const cell = (v: string | number) => { const t = String(v); if (/^-?\d+(\.\d+)?$/.test(t)) return t; return /[",\n\r]/.test(t) || /^[=+\-@\t\r]/.test(t) ? `"${t.replace(/"/g, '""').replace(/^([=+\-@\t\r])/, "'$1")}"` : t; };

// The commission report as CSV (Finance and administrators only).
export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u || (u.role !== "FINANCE" && u.role !== "ADMIN")) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const from = valid(url.searchParams.get("from")), to = valid(url.searchParams.get("to"));
  if (!from || !to) return new Response("Choose the period", { status: 400 });
  const r = await commissionReport(from, to);
  const d = (v: Date | null) => (v ? new Date(v).toISOString().slice(0, 10) : "");
  const lines: (string | number)[][] = [["Employee number", "Consultant", "Commissions generated", "Earned (RWF)", "Pending (RWF)", "Adjustments (RWF)", "Reversed (RWF)", "Paid (RWF)", "Outstanding today (RWF)"],
    ...r.rows.map((x) => [x.employeeNumber, x.name, x.services, fromC(x.earned), fromC(x.pending), fromC(x.adjustments), fromC(x.reversed), fromC(x.paid), fromC(x.outstanding)]),
    ["", "Total", r.totals.services, fromC(r.totals.earned), fromC(r.totals.pending), fromC(r.totals.adjustments), fromC(r.totals.reversed), fromC(r.totals.paid), fromC(r.totals.outstanding)],
    [],
    ["Commission", "Consultant", "Client", "Application", "Service", "Initial payment", "Currency", "Payment approved", "Commission (RWF)", "Status", "Generated", "Paid (RWF)"],
    ...r.details.map((x) => [x.reference, x.consultant, x.client, x.application, x.service, x.initialPayment, x.initialCurrency, d(x.paymentApprovedAt), x.amount, STATUS_LABEL[x.status] ?? x.status, d(x.generatedAt), x.paidAmount])];
  return new Response(lines.map((l) => l.map(cell).join(",")).join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="commissions-${from}-to-${to}.csv"` } });
}

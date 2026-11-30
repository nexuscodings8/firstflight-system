import { getCurrentUser } from "@/lib/auth";
import { fromC } from "@/lib/commission-calc";
import { commissionReport } from "@/lib/commission-report";

const valid = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const cell = (v: string | number) => { const t = String(v); if (/^-?\d+(\.\d+)?$/.test(t)) return t; return /[",\n]/.test(t) || /^[=+\-@]/.test(t) ? `"${t.replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"` : t; };

// The commission report as CSV (Finance and administrators only).
export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u || (u.role !== "FINANCE" && u.role !== "ADMIN")) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const from = valid(url.searchParams.get("from")), to = valid(url.searchParams.get("to"));
  if (!from || !to) return new Response("Choose the period", { status: 400 });
  const r = await commissionReport(from, to);
  const lines = [["Employee number", "Consultant", "Services completed", "Earned (verified, RWF)", "Pending (RWF)", "Adjustments (RWF)", "Paid (RWF)", "Outstanding today (RWF)"],
    ...r.rows.map((x) => [x.employeeNumber, x.name, x.services, fromC(x.earned), fromC(x.pending), fromC(x.adjustments), fromC(x.paid), fromC(x.outstanding)]),
    ["", "Total", r.totals.services, fromC(r.totals.earned), fromC(r.totals.pending), fromC(r.totals.adjustments), fromC(r.totals.paid), fromC(r.totals.outstanding)]];
  return new Response(lines.map((l) => l.map(cell).join(",")).join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="commissions-${from}-to-${to}.csv"` } });
}

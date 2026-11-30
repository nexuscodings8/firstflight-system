import ExcelJS from "exceljs";
import { getCurrentUser } from "@/lib/auth";
import { Pdf, pdfResponse } from "@/lib/pdf";
import { buildReport, fmtAmount, REPORTS } from "@/lib/accounting/doc";
import { currencies, kigaliToday, validDate } from "@/lib/accounting/reports";
import { logActivity } from "@/lib/activity";
import { db } from "@/db";

// Accounting reports as PDF or Excel (Finance and administrators only). Same rows as the on-screen preview.
export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u || u.mustChangePassword || (u.role !== "FINANCE" && u.role !== "ADMIN")) return new Response("Not found", { status: 404 });
  const q = new URL(req.url).searchParams;
  const type = q.get("type") ?? "", format = q.get("format") === "xlsx" ? "xlsx" : "pdf";
  if (!REPORTS[type]) return new Response("Unknown report", { status: 400 });
  const cur = (await currencies()).includes(q.get("currency") ?? "") ? q.get("currency")! : (await currencies())[0];
  const to = validDate(q.get("to")) ?? kigaliToday(), from = validDate(q.get("from")) ?? `${to.slice(0, 8)}01`;
  const doc = await buildReport(type, { currency: cur, from, to, accountId: q.get("account"), sourceType: q.get("source") || null });
  if (!doc) return new Response("Choose an account", { status: 400 });
  await logActivity(db, { actorId: u.id, action: "accounting.export", entityType: "report", entityId: type, summary: `${u.name} exported the ${doc.title.toLowerCase()} (${from} to ${to}, ${cur}) as ${format.toUpperCase()}` });
  const name = `${type}-${cur}-${from}-to-${to}`;
  if (format === "pdf") {
    const p = await Pdf.create(doc.title.toUpperCase(), `${from} to ${to}`);
    await p.text(doc.subtitle, { size: 9, color: "muted", gap: 8 });
    const cell = (c: string | number | null, amount?: boolean) => (c === null ? "" : typeof c === "number" && amount ? fmtAmount(c, "").trim() : String(c));
    await p.table(doc.columns.map((c) => c.label), doc.rows.map((r) => r.cells.map((c, i) => (r.kind && i === 0 && typeof c === "string" ? c.toUpperCase() : cell(c, doc.columns[i]?.amount)))), doc.columns.map((c) => c.width));
    for (const n of doc.notes) await p.text(n, { size: 9, color: "muted", gap: 4 });
    await p.text(`Generated ${new Date().toISOString().replace("T", " ").slice(0, 16)} UTC by ${u.name}`, { size: 8, color: "muted" });
    return pdfResponse(await p.bytes(), `${name}.pdf`);
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = u.name;
  const ws = wb.addWorksheet(type.slice(0, 30));
  ws.addRow([doc.title]).font = { bold: true, size: 14 };
  ws.addRow([doc.subtitle]);
  ws.addRow([]);
  const head = ws.addRow(doc.columns.map((c) => c.label));
  head.font = { bold: true };
  head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF04429F" } }; c.font = { bold: true, color: { argb: "FFFFFFFF" } }; });
  for (const r of doc.rows) {
    const row = ws.addRow(r.cells.map((c, i) => (typeof c === "number" && doc.columns[i]?.amount ? c / 100 : c)));
    if (r.kind) row.font = { bold: true };
    doc.columns.forEach((c, i) => { if (c.amount) row.getCell(i + 1).numFmt = "#,##0.00;[Red]-#,##0.00"; });
  }
  ws.addRow([]);
  for (const n of doc.notes) ws.addRow([n]).font = { italic: true };
  ws.columns.forEach((c, i) => { c.width = Math.max(12, Math.round((doc.columns[i]?.width ?? 0.15) * 120)); });
  const buf = await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(buf as ArrayBuffer), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}.xlsx"` } });
}

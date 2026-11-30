import { fmtAmount, type ReportDoc } from "@/lib/accounting/doc";

/** Renders a report document on screen (and on paper: it prints cleanly without the dashboard around it). */
export function ReportTable({ doc, currency }: { doc: ReportDoc; currency: string }) {
  return (
    <section className="card overflow-x-auto p-5 print:p-0 print:shadow-none" data-testid="report">
      <h2 className="text-xl">{doc.title}</h2>
      <p className="text-sm muted">{doc.subtitle}</p>
      <table className="mt-3 w-full min-w-[640px] text-sm">
        <thead className="text-left text-xs uppercase tracking-wide muted"><tr>{doc.columns.map((c) => <th key={c.label} className={`border-b border-line py-2 pr-3 ${c.amount ? "text-right" : ""}`}>{c.label}</th>)}</tr></thead>
        <tbody>{doc.rows.map((r, i) => (
          <tr key={i} data-kind={r.kind ?? "line"} className={r.kind === "section" ? "bg-mist font-semibold" : r.kind === "grand" ? "border-t-2 border-ink font-bold" : r.kind === "total" ? "border-t border-line font-semibold" : ""}>
            {r.cells.map((c, j) => <td key={j} className={`py-1.5 pr-3 align-top ${doc.columns[j]?.amount ? "whitespace-nowrap text-right tabular-nums" : ""}`}>{c === null ? "" : typeof c === "number" && doc.columns[j]?.amount ? fmtAmount(c, currency) : String(c)}</td>)}
          </tr>))}</tbody>
      </table>
      {doc.notes.map((n) => <p key={n} className="mt-2 text-sm" data-testid="report-note">{n}</p>)}
    </section>
  );
}

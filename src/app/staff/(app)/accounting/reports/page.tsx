import Link from "next/link";
import { buildReport, REPORTS } from "@/lib/accounting/doc";
import { periodOf } from "@/lib/accounting/reports";
import { PeriodFilter } from "@/components/accounting/period-filter";
import { ExportLinks } from "@/components/accounting/export-links";
import { ReportTable } from "@/components/accounting/report-table";

export const metadata = { title: "Financial statements and reports" };
const LIST = ["income", "balance", "cashflow", "trial", "summary", "audit"] as const;
const AS_OF = new Set(["balance", "trial"]);

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ type?: string; from?: string; to?: string; currency?: string }> }) {
  const sp = await searchParams;
  const type = LIST.includes(sp.type as (typeof LIST)[number]) ? sp.type! : "income";
  const p = await periodOf(sp);
  const doc = await buildReport(type, { currency: p.currency, from: p.from, to: p.to });
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[clamp(26px,3vw,36px)]">Financial statements and reports</h1><p className="mt-1 text-sm muted">Calculated from the posted journal entries for the period you choose. Preview, print, or download as PDF or Excel.</p></div>
        <ExportLinks type={type} params={{ from: p.from, to: p.to, currency: p.currency }} />
      </div>
      <nav aria-label="Reports" className="no-print flex flex-wrap gap-1">{LIST.map((t) => <Link key={t} href={`/staff/accounting/reports?type=${t}&from=${p.from}&to=${p.to}&currency=${p.currency}`} aria-current={t === type ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${t === type ? "bg-brand text-white" : "bg-white text-brand hover:bg-mist"}`}>{REPORTS[t]}</Link>)}</nav>
      <PeriodFilter from={p.from} to={p.to} currency={p.currency} currencies={p.currencies} asOf={AS_OF.has(type)}><input type="hidden" name="type" value={type} /></PeriodFilter>
      {doc && <ReportTable doc={doc} currency={p.currency} />}
    </>
  );
}

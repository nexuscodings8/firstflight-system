import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { fromC, rwf } from "@/lib/commission-calc";
import { commissionReport } from "@/lib/commission-report";


export const metadata = { title: "Commission reports" };
const rc = (c: number) => rwf(fromC(c)); // cents
const ymd = (d: Date) => new Date(+d + 2 * 3_600_000).toISOString().slice(0, 10);
const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export default async function CommissionReport({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  await requireUser(["FINANCE", "ADMIN"], "/staff/commissions/report");
  const sp = await searchParams;
  const now = new Date();
  const from = valid(sp.from) ?? ymd(new Date(now.getFullYear(), now.getMonth(), 1, 12));
  const to = valid(sp.to) ?? ymd(now);
  const r = await commissionReport(from, to);
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[clamp(26px,3vw,36px)]">Commission reports</h1><p className="mt-1 text-sm muted">Commissions earned and paid from {from} to {to}, by consultant. Outstanding is the balance today.</p></div>
        <Link className="btn-ghost btn-sm" href="/staff/commissions">Back to Commission Management</Link>
      </div>
      <form className="card flex flex-wrap items-end gap-3 p-5">
        <div><label className="label" htmlFor="r-f">From</label><input id="r-f" name="from" type="date" defaultValue={from} className="input" /></div>
        <div><label className="label" htmlFor="r-t">To</label><input id="r-t" name="to" type="date" defaultValue={to} className="input" /></div>
        <button className="btn-primary btn-sm">Show report</button>
        <a className="btn-ghost btn-sm" href={`/staff/commissions/report/csv?from=${from}&to=${to}`}>Download CSV</a>
      </form>
      <section className="card overflow-x-auto p-5">
        <table className="w-full min-w-[760px] text-sm" data-testid="commission-report">
          <thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Employee no.</th><th className="py-2 pr-3">Consultant</th><th className="py-2 pr-3 text-right">Services</th><th className="py-2 pr-3 text-right">Earned (verified)</th><th className="py-2 pr-3 text-right">Pending</th><th className="py-2 pr-3 text-right">Adjustments</th><th className="py-2 pr-3 text-right">Paid</th><th className="py-2 text-right">Outstanding</th></tr></thead>
          <tbody className="divide-y divide-line">{r.rows.map((x) => (
            <tr key={x.employeeNumber + x.name} data-testid="report-row"><td className="py-2 pr-3 font-mono text-xs">{x.employeeNumber}</td><td className="py-2 pr-3">{x.name}</td><td className="py-2 pr-3 text-right">{x.services}</td><td className="py-2 pr-3 text-right">{rc(x.earned)}</td><td className="py-2 pr-3 text-right">{rc(x.pending)}</td><td className="py-2 pr-3 text-right">{rc(x.adjustments)}</td><td className="py-2 pr-3 text-right">{rc(x.paid)}</td><td className="py-2 text-right font-semibold">{rc(x.outstanding)}</td></tr>
          ))}</tbody>
          <tfoot className="border-t-2 border-ink font-semibold"><tr><td className="py-2 pr-3" colSpan={2}>Total (commission expense paid: <span data-testid="report-total-paid">{rc(r.totals.paid)}</span>)</td><td className="py-2 pr-3 text-right">{r.totals.services}</td><td className="py-2 pr-3 text-right">{rc(r.totals.earned)}</td><td className="py-2 pr-3 text-right">{rc(r.totals.pending)}</td><td className="py-2 pr-3 text-right">{rc(r.totals.adjustments)}</td><td className="py-2 pr-3 text-right">{rc(r.totals.paid)}</td><td className="py-2 text-right">{rc(r.totals.outstanding)}</td></tr></tfoot>
        </table>
      </section>
    </div>
  );
}

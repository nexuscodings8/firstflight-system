import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { fromC, rwf, STATUS_LABEL } from "@/lib/commission-calc";
import { date, money, SERVICE_LABEL } from "@/lib/format";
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
          <thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Employee no.</th><th className="py-2 pr-3">Consultant</th><th className="py-2 pr-3 text-right">Commissions</th><th className="py-2 pr-3 text-right">Earned</th><th className="py-2 pr-3 text-right">Pending</th><th className="py-2 pr-3 text-right">Adjustments</th><th className="py-2 pr-3 text-right">Reversed</th><th className="py-2 pr-3 text-right">Paid</th><th className="py-2 text-right">Outstanding</th></tr></thead>
          <tbody className="divide-y divide-line">{r.rows.map((x) => (
            <tr key={x.employeeNumber + x.name} data-testid="report-row"><td className="py-2 pr-3 font-mono text-xs">{x.employeeNumber}</td><td className="py-2 pr-3">{x.name}</td><td className="py-2 pr-3 text-right">{x.services}</td><td className="py-2 pr-3 text-right">{rc(x.earned)}</td><td className="py-2 pr-3 text-right">{rc(x.pending)}</td><td className="py-2 pr-3 text-right">{rc(x.adjustments)}</td><td className="py-2 pr-3 text-right">{rc(x.reversed)}</td><td className="py-2 pr-3 text-right">{rc(x.paid)}</td><td className="py-2 text-right font-semibold">{rc(x.outstanding)}</td></tr>
          ))}</tbody>
          <tfoot className="border-t-2 border-ink font-semibold"><tr><td className="py-2 pr-3" colSpan={2}>Total (commissions paid: <span data-testid="report-total-paid">{rc(r.totals.paid)}</span>)</td><td className="py-2 pr-3 text-right">{r.totals.services}</td><td className="py-2 pr-3 text-right">{rc(r.totals.earned)}</td><td className="py-2 pr-3 text-right">{rc(r.totals.pending)}</td><td className="py-2 pr-3 text-right">{rc(r.totals.adjustments)}</td><td className="py-2 pr-3 text-right">{rc(r.totals.reversed)}</td><td className="py-2 pr-3 text-right">{rc(r.totals.paid)}</td><td className="py-2 text-right">{rc(r.totals.outstanding)}</td></tr></tfoot>
        </table>
      </section>
      <section className="card overflow-x-auto p-5" aria-labelledby="rd-h">
        <h2 id="rd-h" className="mb-3 text-xl">Commissions generated in the period</h2>
        {r.details.length ? <table className="w-full min-w-[960px] text-sm" data-testid="commission-report-details">
          <thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Commission</th><th className="py-2 pr-3">Consultant</th><th className="py-2 pr-3">Client</th><th className="py-2 pr-3">Application</th><th className="py-2 pr-3">Service</th><th className="py-2 pr-3 text-right">Initial payment</th><th className="py-2 pr-3">Payment approved</th><th className="py-2 pr-3 text-right">Commission</th><th className="py-2 pr-3">Status</th><th className="py-2">Generated</th></tr></thead>
          <tbody className="divide-y divide-line">{r.details.map((x) => (
            <tr key={x.reference}><td className="py-2 pr-3 font-mono text-xs">{x.reference}</td><td className="py-2 pr-3">{x.consultant}</td><td className="py-2 pr-3">{x.client}</td><td className="py-2 pr-3">{x.application}</td><td className="py-2 pr-3">{x.service ? SERVICE_LABEL[x.service] ?? x.service : "-"}</td><td className="py-2 pr-3 text-right">{x.initialPayment ? money(x.initialPayment, x.initialCurrency || "RWF") : "-"}</td><td className="py-2 pr-3">{x.paymentApprovedAt ? date(x.paymentApprovedAt) : "-"}</td><td className="py-2 pr-3 text-right">{rwf(x.amount)}</td><td className="py-2 pr-3">{STATUS_LABEL[x.status] ?? x.status}</td><td className="py-2">{date(x.generatedAt)}</td></tr>
          ))}</tbody>
        </table> : <p className="text-sm muted">No commissions generated in this period.</p>}
      </section>
    </div>
  );
}

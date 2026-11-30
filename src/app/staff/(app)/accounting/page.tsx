import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { balanceSheet, incomeStatement, periodOf, trialBalance } from "@/lib/accounting/reports";
import { fmtAmount } from "@/lib/accounting/doc";
import { unpostedCount, SOURCE_LABEL } from "@/lib/accounting/post";
import { date } from "@/lib/format";
import { Kpi, KpiRow } from "@/components/shell/app-shell";
import { ActionForm } from "@/components/action-form";
import { PeriodFilter } from "@/components/accounting/period-filter";
import { postMissingEntries } from "./actions";

export const metadata = { title: "Accounting" };

export default async function AccountingDashboard({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; currency?: string }> }) {
  const p = await periodOf(await searchParams);
  const [is, bs, tb, unposted, pending, recent] = await Promise.all([
    incomeStatement(p.currency, p.from, p.to), balanceSheet(p.currency, p.to), trialBalance(p.currency, p.to), unpostedCount(db),
    db.select({ n: sql<number>`count(*)::int` }).from(s.accountingAdjustments).where(eq(s.accountingAdjustments.status, "PENDING")),
    db.query.journalEntries.findMany({ where: eq(s.journalEntries.currency, p.currency), orderBy: [desc(s.journalEntries.createdAt)], limit: 8, with: { lines: { columns: { debit: true } } } }),
  ]);
  const cash = bs.assets.filter((a) => ["1000", "1010", "1020", "1030"].includes(a.code));
  const m = (c: number) => fmtAmount(c, p.currency);
  return (
    <>
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Accounting</h1><p className="mt-1 max-w-3xl text-sm muted">Double-entry books kept automatically from verified payments, refund payouts, commission payments and expenses, plus adjustments approved by a second person. Amounts are kept per currency.</p></div>
      <PeriodFilter from={p.from} to={p.to} currency={p.currency} currencies={p.currencies} />
      <KpiRow>
        <Kpi label="Income (after refunds)" value={<span data-testid="kpi-income">{m(is.totalIncome)}</span>} icon="money" />
        <Kpi label="Expenses" value={<span data-testid="kpi-expenses">{m(is.totalExpenses)}</span>} icon="receipt" tone={1} />
        <Kpi label={is.net >= 0 ? "Net profit" : "Net loss"} value={<span data-testid="kpi-net">{m(is.net)}</span>} icon="chart" tone={2} />
        <Kpi label="Cash, bank and mobile money" value={<span data-testid="kpi-cash">{m(cash.reduce((n, a) => n + a.amount, 0))}</span>} icon="wallet" tone={3} />
      </KpiRow>
      <div className="grid gap-4 lg:grid-cols-3">
        <section className="card p-5" aria-labelledby="chk-h">
          <h2 id="chk-h" className="text-lg">Checks</h2>
          <ul className="mt-2 grid gap-2 text-sm">
            <li data-testid="check-trial">{tb.balanced ? "✓ Trial balance agrees" : "✗ Trial balance does not agree"}: debits {m(tb.debit)}, credits {m(tb.credit)}</li>
            <li data-testid="check-balance">{bs.balanced ? "✓ Balance sheet balances" : "✗ Balance sheet does not balance"}</li>
            <li data-testid="check-unposted">{unposted ? `✗ ${unposted} verified transaction${unposted === 1 ? " isn't" : "s aren't"} in the books yet` : "✓ Every verified transaction is in the books"}</li>
            <li>{pending[0].n ? <Link className="font-semibold text-brand underline" href="/staff/accounting/adjustments">{pending[0].n} adjustment{pending[0].n === 1 ? "" : "s"} waiting for approval</Link> : "No adjustments waiting for approval"}</li>
          </ul>
          {unposted > 0 && <ActionForm action={postMissingEntries} submit="Post the missing entries" className="mt-3 grid"><span className="sr-only">Posts each verified transaction once</span></ActionForm>}
        </section>
        <section className="card p-5 lg:col-span-2" aria-labelledby="cash-h">
          <h2 id="cash-h" className="text-lg">Cash accounts at {p.to}</h2>
          <ul className="mt-2 divide-y divide-line text-sm">{cash.length ? cash.map((a) => <li key={a.code} className="flex justify-between py-2"><Link className="text-brand underline" href={`/staff/accounting/ledger?account=${a.accountId}&currency=${p.currency}`}>{a.code} {a.name}</Link><span className="font-semibold tabular-nums">{m(a.amount)}</span></li>) : <li className="py-2 muted">No movements yet in {p.currency}.</li>}</ul>
        </section>
      </div>
      <section className="card p-5" aria-labelledby="rec-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="rec-h" className="text-lg">Latest journal entries ({p.currency})</h2><Link className="text-sm font-semibold text-brand underline" href={`/staff/accounting/journal?currency=${p.currency}`}>Open the journal</Link></div>
        <ul className="mt-2 divide-y divide-line text-sm">{recent.map((e) => <li key={e.id} className="flex flex-wrap justify-between gap-2 py-2"><span><span className="font-mono text-xs">{e.number}</span> · {date(e.entryDate)} · {SOURCE_LABEL[e.sourceType]} · {e.description}</span><span className="font-semibold tabular-nums">{m(e.lines.reduce((n, l) => n + Math.round(Number(l.debit) * 100), 0))}</span></li>)}</ul>
        {!recent.length && <p className="mt-2 text-sm muted">Nothing posted yet in {p.currency}.</p>}
      </section>
    </>
  );
}

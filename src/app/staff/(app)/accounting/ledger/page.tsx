import { accounts, ledger, periodOf } from "@/lib/accounting/reports";
import { buildReport } from "@/lib/accounting/doc";
import { SOURCE_LABEL } from "@/lib/accounting/post";
import { PeriodFilter } from "@/components/accounting/period-filter";
import { ExportLinks } from "@/components/accounting/export-links";
import { ReportTable } from "@/components/accounting/report-table";

export const metadata = { title: "Ledgers" };

export default async function LedgerPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; currency?: string; account?: string; source?: string }> }) {
  const sp = await searchParams;
  const p = await periodOf(sp);
  const accs = await accounts();
  const acc = accs.find((a) => a.id === sp.account) ?? accs.find((a) => a.code === "1010") ?? accs[0];
  const source = sp.source && SOURCE_LABEL[sp.source] ? sp.source : "";
  const [doc, l] = await Promise.all([buildReport("ledger", { currency: p.currency, from: p.from, to: p.to, accountId: acc.id, sourceType: source || null }), ledger({ accountId: acc.id, currency: p.currency, from: p.from, to: p.to })]);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[clamp(26px,3vw,36px)]">Ledgers</h1><p className="mt-1 text-sm muted">One account&apos;s transactions with opening balance, running balance and closing balance for the period.</p></div>
        <ExportLinks type="ledger" params={{ from: p.from, to: p.to, currency: p.currency, account: acc.id, source }} />
      </div>
      <PeriodFilter from={p.from} to={p.to} currency={p.currency} currencies={p.currencies}>
        <div><label className="label" htmlFor="l-acc">Account</label><select id="l-acc" name="account" defaultValue={acc.id} className="input">{accs.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
        <div><label className="label" htmlFor="l-src">Transaction type</label><select id="l-src" name="source" defaultValue={source} className="input"><option value="">All</option>{Object.entries(SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      </PeriodFilter>
      {l && <p className="text-sm" data-testid="ledger-closing">Closing balance of {acc.code} {acc.name} at {p.to}: <strong>{(l.closing / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })} {p.currency}</strong></p>}
      {doc && <ReportTable doc={doc} currency={p.currency} />}
    </>
  );
}

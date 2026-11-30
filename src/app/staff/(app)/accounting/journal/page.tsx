import Link from "next/link";
import { amountText, rateText } from "@/lib/fx-calc";
import { journal, periodOf } from "@/lib/accounting/reports";
import { fmtAmount } from "@/lib/accounting/doc";
import { SOURCE_LABEL } from "@/lib/accounting/post";
import { date } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { PeriodFilter } from "@/components/accounting/period-filter";
import { ExportLinks } from "@/components/accounting/export-links";
import { proposeReversal } from "../actions";

export const metadata = { title: "Journal" };

export default async function JournalPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; currency?: string; source?: string; q?: string }> }) {
  const sp = await searchParams;
  const p = await periodOf(sp);
  const source = sp.source && SOURCE_LABEL[sp.source] ? sp.source : "";
  const q = (sp.q ?? "").trim().slice(0, 60);
  const entries = await journal({ currency: p.currency, from: p.from, to: p.to, sourceType: source || null, q: q || null });
  const m = (c: number) => fmtAmount(c, p.currency);
  const c = (v: string) => Math.round(Number(v) * 100);
  const dr = entries.reduce((n, e) => n + e.lines.reduce((x, l) => x + c(l.debit), 0), 0), cr = entries.reduce((n, e) => n + e.lines.reduce((x, l) => x + c(l.credit), 0), 0);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[clamp(26px,3vw,36px)]">Journal</h1><p className="mt-1 text-sm muted">Every posted transaction in date order, with its debit and credit lines. Entries can&apos;t be edited or deleted; a mistake is corrected by an approved reversal or adjustment.</p></div>
        <ExportLinks type="journal" params={{ from: p.from, to: p.to, currency: p.currency, source }} />
      </div>
      <PeriodFilter from={p.from} to={p.to} currency={p.currency} currencies={p.currencies}>
        <div><label className="label" htmlFor="j-src">Transaction type</label><select id="j-src" name="source" defaultValue={source} className="input"><option value="">All</option>{Object.entries(SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
        <div><label className="label" htmlFor="j-q">Search</label><input id="j-q" name="q" defaultValue={q} className="input" placeholder="JE-, RC-, CP-, EX- or text" /></div>
      </PeriodFilter>
      <p className="text-sm" data-testid="journal-totals">{entries.length} entries · debits <strong>{m(dr)}</strong> · credits <strong>{m(cr)}</strong> {dr === cr ? "· balanced" : "· NOT BALANCED"}</p>
      <div className="grid gap-3">{entries.map((e) => (
        <article key={e.id} id={e.number} className="card p-4" data-testid="journal-entry" data-source={e.sourceType} data-number={e.number}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="font-semibold"><span className="font-mono">{e.number}</span> · {date(e.entryDate)} · {SOURCE_LABEL[e.sourceType] ?? e.sourceType}{e.reversedById && <span className="badge ml-2 bg-slate-100 text-slate-600">Reversed</span>}{e.reversesId && <span className="badge ml-2 bg-purple-50 text-purple-800">Reversal</span>}</p>
              <p className="text-sm">{e.description}</p>
              {e.originalCurrency && e.exchangeRate && <p className="text-xs font-semibold text-brand" data-testid="journal-fx">Original {amountText(c(e.originalAmount ?? "0"), e.originalCurrency)} at {rateText(e.originalCurrency, e.exchangeRate)} = {amountText(e.lines.reduce((x, l) => x + c(l.debit), 0), e.currency)}</p>}
              <p className="text-xs muted">{e.process}{e.recordedBy ? ` · ${e.recordedBy.name} ${e.recordedBy.employeeNumber ?? ""}` : ""}{e.client ? ` · client ${e.client.name}` : ""}{e.application ? ` · ${e.application.reference}` : ""}{e.sourceRef ? ` · ${e.sourceRef}` : ""}</p>
            </div>
          </div>
          <table className="mt-2 w-full text-sm"><thead className="text-left text-xs muted"><tr><th className="py-1 pr-3">Account</th><th className="py-1 pr-3">Memo</th><th className="py-1 pr-3 text-right">Debit</th><th className="py-1 text-right">Credit</th></tr></thead>
            <tbody>{e.lines.map((l) => <tr key={l.id} data-testid="journal-line"><td className="py-1 pr-3"><Link className="text-brand underline" href={`/staff/accounting/ledger?account=${l.accountId}&currency=${p.currency}`}>{l.account.code} {l.account.name}</Link></td><td className="py-1 pr-3 muted">{l.memo}</td><td className="py-1 pr-3 text-right tabular-nums">{Number(l.debit) ? m(c(l.debit)) : ""}</td><td className="py-1 text-right tabular-nums">{Number(l.credit) ? m(c(l.credit)) : ""}</td></tr>)}</tbody></table>
          {!e.reversedById && !e.reversesId && (
            <details className="no-print mt-2"><summary className="cursor-pointer text-sm font-semibold text-brand">Propose a reversal of {e.number}</summary>
              <ActionForm action={proposeReversal} submit="Propose reversal" className="mt-2 flex flex-wrap items-end gap-2" buttonClass="btn-ghost btn-sm">
                <input type="hidden" name="entryId" value={e.id} />
                <div className="grow"><label className="label" htmlFor={`rv-${e.id}`}>Reason</label><input id={`rv-${e.id}`} name="reason" className="input" required maxLength={500} /></div>
              </ActionForm>
            </details>)}
        </article>))}
        {!entries.length && <p className="card p-5 text-sm muted">No entries for this period and currency.</p>}
      </div>
    </>
  );
}

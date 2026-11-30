import Link from "next/link";
import { asc } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { date } from "@/lib/format";
import { currentRates } from "@/lib/fx";
import { amountText, rateText } from "@/lib/fx-calc";
import { fxTransactions, rateHistory } from "@/lib/fx-report";
import { currenciesNeedingRates, unpostedCount } from "@/lib/accounting/post";
import { periodOf } from "@/lib/accounting/reports";
import { ActionForm } from "@/components/action-form";
import { ExportLinks } from "@/components/accounting/export-links";
import { addCurrency, applyRatesToEarlier, setRate, toggleCurrency } from "./actions";

export const metadata = { title: "Exchange rates" };
const stamp = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Africa/Kigali", dateStyle: "medium", timeStyle: "short" });
const nowLocal = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 16);

export default async function RatesPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const p = await periodOf({ ...sp, currency: "RWF" });
  const [rates, curs, history, txs, waiting, missing] = await Promise.all([
    currentRates(), db.select().from(s.currencies).orderBy(asc(s.currencies.code)), rateHistory(), fxTransactions(p.from, p.to), unpostedCount(db), currenciesNeedingRates(db),
  ]);
  const current = new Map(rates.map((r) => [r.currency, r]));
  const foreign = txs.filter((t) => t.currency !== "RWF");
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[clamp(26px,3vw,36px)]">Exchange rates</h1><p className="mt-1 max-w-3xl text-sm muted">The books are kept in RWF. Clients can pay in any active currency that has a rate; each payment keeps the amount and currency the client paid, the rate in effect when it was submitted or confirmed, and its RWF value, permanently.</p></div>
        <ExportLinks type="rates" params={{}} />
      </div>

      <section className="card border-l-4 border-brand p-4 text-sm" aria-labelledby="pol-h" data-testid="rate-policy">
        <h2 id="pol-h" className="text-base">Rate-lock policy</h2>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          <li>A client sees the rate before confirming. That rate is locked with the submitted payment; Finance approves it at the same rate.</li>
          <li>A payment Finance records directly uses the rate in effect on the payment date (now, if it is dated today).</li>
          <li>Rates are never edited or deleted. A change is a new rate taking effect from a date and time after the current one; earlier payments are never recalculated.</li>
          <li>A wrong payment is corrected by a reversal and a new payment, never by changing its rate.</li>
        </ul>
      </section>

      {(missing.length > 0 || waiting > 0) && (
        <section className="card border-amber-300 bg-amber-50 p-4 text-sm" data-testid="fx-waiting">
          {missing.length > 0 && <p><strong>Rate needed:</strong> {missing.join(", ")}. Records in {missing.length === 1 ? "this currency" : "these currencies"} wait until a rate is set.</p>}
          {waiting > 0 && <p className="mt-1">{waiting} earlier record(s) are not yet in the RWF books.</p>}
          {waiting > 0 && <ActionForm action={applyRatesToEarlier} submit="Apply rates to earlier records" className="mt-2 grid" buttonClass="btn-ghost btn-sm"><span className="text-xs muted">Each record uses the rate in effect on its own date. Entries posted in another currency are reversed and re-posted in RWF; nothing is edited.</span></ActionForm>}
        </section>)}

      <section className="card overflow-x-auto p-5" aria-labelledby="cur-h">
        <h2 id="cur-h" className="text-xl">Currencies and current rates</h2>
        <table className="mt-3 w-full min-w-[640px] text-sm"><thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Currency</th><th className="py-2 pr-3">Current rate</th><th className="py-2 pr-3">In effect since</th><th className="py-2 pr-3">Status</th><th className="py-2" /></tr></thead>
          <tbody className="divide-y divide-line">{curs.map((c) => { const r = current.get(c.code); return (
            <tr key={c.code} data-testid="currency-row" data-code={c.code}>
              <td className="py-2 pr-3"><strong>{c.code}</strong> <span className="muted">{c.name}</span></td>
              <td className="py-2 pr-3 tabular-nums" data-testid="current-rate">{c.code === "RWF" ? "Accounting currency" : r ? rateText(c.code, r.rate) : <span className="text-amber-700">No rate yet</span>}</td>
              <td className="py-2 pr-3">{r?.effectiveFrom ? stamp(r.effectiveFrom) : "-"}</td>
              <td className="py-2 pr-3">{c.active ? <span className="badge bg-emerald-50 text-emerald-800">Active</span> : <span className="badge bg-slate-100 text-slate-600">Off</span>}</td>
              <td className="py-2">{c.code !== "RWF" && <ActionForm action={toggleCurrency} submit={c.active ? `Turn off ${c.code}` : `Turn on ${c.code}`} buttonClass="btn-ghost btn-sm"><input type="hidden" name="code" value={c.code} /></ActionForm>}</td>
            </tr>); })}</tbody></table>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="card p-5" aria-labelledby="set-h">
          <h2 id="set-h" className="text-xl">Set a new rate</h2>
          <ActionForm action={setRate} submit="Save the rate" className="mt-3 grid gap-3 sm:grid-cols-2">
            <div><label className="label" htmlFor="fx-cur">Currency</label><select id="fx-cur" name="currency" className="input" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...curs.filter((c) => c.active && c.code !== "RWF").map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)]}</select></div>
            <div><label className="label" htmlFor="fx-rate">RWF for 1 unit</label><input id="fx-rate" name="rate" inputMode="decimal" className="input" required placeholder="1450.50" /></div>
            <div><label className="label" htmlFor="fx-when">Effective from (Kigali time)</label><input id="fx-when" name="effectiveFrom" type="datetime-local" defaultValue={nowLocal()} className="input" required /></div>
            <div><label className="label" htmlFor="fx-note">Note or source (optional)</label><input id="fx-note" name="note" className="input" maxLength={300} placeholder="BNR reference rate" /></div>
          </ActionForm>
        </section>
        <section className="card p-5" aria-labelledby="add-h">
          <h2 id="add-h" className="text-xl">Add a currency</h2>
          <ActionForm action={addCurrency} submit="Add the currency" className="mt-3 grid gap-3 sm:grid-cols-[8rem_1fr]">
            <div><label className="label" htmlFor="cur-code">Code</label><input id="cur-code" name="code" className="input uppercase" required maxLength={3} placeholder="KES" /></div>
            <div><label className="label" htmlFor="cur-name">Name</label><input id="cur-name" name="name" className="input" required maxLength={60} placeholder="Kenyan shilling" /></div>
          </ActionForm>
        </section>
      </div>

      <section className="card overflow-x-auto p-5" aria-labelledby="hist-h">
        <h2 id="hist-h" className="text-xl">Rate history</h2>
        <table className="mt-3 w-full min-w-[720px] text-sm"><thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Rate</th><th className="py-2 pr-3">Effective from</th><th className="py-2 pr-3">Set by</th><th className="py-2 pr-3">Recorded</th><th className="py-2">Note</th></tr></thead>
          <tbody className="divide-y divide-line">{history.map((r) => <tr key={r.id} data-testid="rate-history-row" data-code={r.currency}><td className="py-2 pr-3 tabular-nums">{rateText(r.currency, r.rate)}{current.get(r.currency)?.id === r.id && <span className="badge ml-2 bg-emerald-50 text-emerald-800">Current</span>}</td><td className="py-2 pr-3">{stamp(r.effectiveFrom)}</td><td className="py-2 pr-3">{r.createdBy.name} <span className="text-xs muted">{r.createdBy.employeeNumber}</span></td><td className="py-2 pr-3">{stamp(r.createdAt)}</td><td className="py-2 muted">{r.note}</td></tr>)}</tbody></table>
        {!history.length && <p className="mt-2 text-sm muted">No rates set yet. Payments in other currencies are refused until a rate is set.</p>}
      </section>

      <section className="card overflow-x-auto p-5" aria-labelledby="tx-h">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="tx-h" className="text-xl">Multi-currency transactions</h2>
          <ExportLinks type="fx" params={{ from: p.from, to: p.to }} />
        </div>
        <form className="no-print mt-3 flex flex-wrap items-end gap-2" method="get">
          <div><label className="label" htmlFor="tx-from">From</label><input id="tx-from" name="from" type="date" defaultValue={p.from} className="input" /></div>
          <div><label className="label" htmlFor="tx-to">To</label><input id="tx-to" name="to" type="date" defaultValue={p.to} className="input" /></div>
          <button className="btn-ghost btn-sm">Show</button>
        </form>
        <table className="mt-3 w-full min-w-[860px] text-sm"><thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Record</th><th className="py-2 pr-3 text-right">Original</th><th className="py-2 pr-3">Rate</th><th className="py-2 pr-3 text-right">RWF</th><th className="py-2">Journal</th></tr></thead>
          <tbody className="divide-y divide-line">{foreign.map((t) => <tr key={`${t.kind}${t.ref}`} data-testid="fx-row"><td className="py-2 pr-3">{date(t.date)}</td><td className="py-2 pr-3">{t.kind} <span className="font-mono text-xs">{t.ref}</span>{t.who && <span className="block text-xs muted">{t.href ? <Link className="underline" href={t.href}>{t.who}</Link> : t.who}</span>}</td><td className="py-2 pr-3 text-right tabular-nums">{amountText(t.original, t.currency)}</td><td className="py-2 pr-3">{t.rate ? rateText(t.currency, t.rate) : <span className="text-amber-700">rate not set</span>}</td><td className="py-2 pr-3 text-right tabular-nums font-semibold">{t.rwf !== null ? amountText(t.rwf, "RWF") : "-"}</td><td className="py-2 font-mono text-xs">{t.entry ?? "not posted"}</td></tr>)}</tbody></table>
        {!foreign.length && <p className="mt-2 text-sm muted">No foreign-currency payments, payouts or expenses in this period.</p>}
      </section>
    </>
  );
}

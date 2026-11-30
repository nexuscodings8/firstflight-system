// Period and currency picker for accounting pages (a plain GET form, so the URL can be bookmarked or shared).
export function PeriodFilter({ from, to, currency, currencies, asOf = false, children }: { from?: string; to: string; currency: string; currencies: string[]; asOf?: boolean; children?: React.ReactNode }) {
  return (
    <form className="no-print card flex flex-wrap items-end gap-3 p-4" aria-label="Period">
      {!asOf && <div><label className="label" htmlFor="pf-from">From</label><input id="pf-from" name="from" type="date" defaultValue={from} className="input" /></div>}
      <div><label className="label" htmlFor="pf-to">{asOf ? "As of" : "To"}</label><input id="pf-to" name="to" type="date" defaultValue={to} className="input" /></div>
      <div><label className="label" htmlFor="pf-cur">Currency</label><select id="pf-cur" name="currency" defaultValue={currency} className="input">{currencies.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
      {children}
      <button className="btn-primary btn-sm">Show</button>
    </form>
  );
}

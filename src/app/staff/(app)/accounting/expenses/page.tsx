import { desc } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { accounts, kigaliToday } from "@/lib/accounting/reports";
import { date, money } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { recordExpense } from "../actions";
import { currentRates } from "@/lib/fx";
import { amountText, rateText } from "@/lib/fx-calc";

export const metadata = { title: "Expenses" };

export default async function ExpensesPage() {
  const [accs, list, entries, rates] = await Promise.all([
    accounts(),
    db.query.expenses.findMany({ orderBy: [desc(s.expenses.spentOn), desc(s.expenses.createdAt)], limit: 200, with: { account: { columns: { code: true, name: true } }, paidFrom: { columns: { name: true } }, recordedBy: { columns: { name: true } } } }),
    db.select({ sourceId: s.journalEntries.sourceId, number: s.journalEntries.number }).from(s.journalEntries),
    currentRates(),
  ]);
  const je = new Map(entries.map((e) => [e.sourceId, e.number]));
  return (
    <>
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Expenses</h1><p className="mt-1 text-sm muted">A recorded business expense is posted to the books at once, in RWF (an expense in another currency is converted at the rate in effect on its date, and keeps its original amount) (the expense account up, the account it was paid from down). To correct one, propose a reversal from the journal.</p></div>
      <section className="card p-5" aria-labelledby="ex-h">
        <h2 id="ex-h" className="text-xl">Record an expense</h2>
        <ActionForm action={recordExpense} submit="Record and post the expense" className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label" htmlFor="ex-d">Date</label><input id="ex-d" name="spentOn" type="date" defaultValue={kigaliToday()} className="input" required /></div>
          <div><label className="label" htmlFor="ex-a">Category</label><select id="ex-a" name="accountId" className="input" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...accs.filter((a) => a.type === "EXPENSE" && a.active && a.code !== "5000").map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)]}</select></div>
          <div><label className="label" htmlFor="ex-f">Paid from</label><select id="ex-f" name="paidFromId" className="input" required defaultValue="">{[<option key="" value="" disabled>Choose…</option>, ...accs.filter((a) => a.cash).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)]}</select></div>
          <div className="grid grid-cols-[1fr_6rem] gap-2"><div><label className="label" htmlFor="ex-amt">Amount</label><input id="ex-amt" name="amount" inputMode="decimal" className="input" required /></div><div><label className="label" htmlFor="ex-c">Currency</label><select id="ex-c" name="currency" className="input" defaultValue="RWF">{rates.map((r) => <option key={r.currency} value={r.currency}>{r.currency}</option>)}</select></div></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="ex-desc">Description</label><input id="ex-desc" name="description" className="input" required maxLength={300} /></div>
          <div><label className="label" htmlFor="ex-s">Supplier (optional)</label><input id="ex-s" name="supplier" className="input" maxLength={120} /></div>
          <div><label className="label" htmlFor="ex-r">Payment reference (optional)</label><input id="ex-r" name="paymentReference" className="input" maxLength={80} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="ex-f2">Receipt (optional, PDF, JPG or PNG)</label><input id="ex-f2" name="receipt" type="file" accept="application/pdf,image/jpeg,image/png" className="input" /></div>
        </ActionForm>
      </section>
      <section className="card overflow-x-auto p-5" aria-labelledby="exl-h">
        <h2 id="exl-h" className="text-xl">Recorded expenses</h2>
        <table className="mt-3 w-full min-w-[760px] text-sm"><thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Date</th><th className="py-2 pr-3">Reference</th><th className="py-2 pr-3">Description</th><th className="py-2 pr-3">Category</th><th className="py-2 pr-3">Paid from</th><th className="py-2 pr-3 text-right">Amount</th><th className="py-2">Journal</th></tr></thead>
          <tbody className="divide-y divide-line">{list.map((e) => <tr key={e.id} data-testid="expense-row"><td className="py-2 pr-3">{date(e.spentOn)}</td><td className="py-2 pr-3 font-mono text-xs">{e.reference}</td><td className="py-2 pr-3">{e.description}{e.supplier ? ` · ${e.supplier}` : ""}<span className="block text-xs muted">by {e.recordedBy.name}{e.receiptKey ? <> · <a className="text-brand underline" href={`/api/files/expense-receipt/${e.id}?inline=1`} target="_blank" rel="noopener">receipt</a></> : null}</span></td><td className="py-2 pr-3">{e.account.code} {e.account.name}</td><td className="py-2 pr-3">{e.paidFrom.name}</td><td className="py-2 pr-3 text-right tabular-nums">{money(e.amount, e.currency)}{e.currency !== "RWF" && e.rwfAmount !== null && e.exchangeRate ? <span className="block text-xs muted">{amountText(Math.round(Number(e.rwfAmount) * 100), "RWF")} at {rateText(e.currency, e.exchangeRate)}</span> : null}</td><td className="py-2 font-mono text-xs">{je.get(e.id) ?? "not posted"}</td></tr>)}</tbody></table>
        {!list.length && <p className="mt-2 text-sm muted">No expenses recorded yet.</p>}
      </section>
    </>
  );
}

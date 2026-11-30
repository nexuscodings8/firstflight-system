import { desc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { accounts, kigaliToday } from "@/lib/accounting/reports";
import { fmtAmount } from "@/lib/accounting/doc";
import { date, dateTime, money } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { decideAdjustment, proposeAdjustment, recordReconciliation } from "../actions";

export const metadata = { title: "Controls and adjustments" };
const KIND: Record<string, string> = { CORRECTION: "Correction", RECONCILIATION: "Reconciliation difference", REVERSAL: "Reversal", OTHER: "Other adjustment" };
const STATUS: Record<string, string> = { PENDING: "Waiting for approval", APPROVED: "Approved and posted", REJECTED: "Rejected" };

export default async function AdjustmentsPage() {
  const me = await requireUser(["FINANCE", "ADMIN"], "/staff/accounting/adjustments");
  const [accs, list, recs, invoices] = await Promise.all([
    accounts(),
    db.query.accountingAdjustments.findMany({ orderBy: [desc(s.accountingAdjustments.createdAt)], limit: 200, with: { initiatedBy: { columns: { name: true } }, decidedBy: { columns: { name: true } }, journalEntry: { columns: { number: true } }, relatedEntry: { columns: { number: true } } } }),
    db.query.reconciliations.findMany({ orderBy: [desc(s.reconciliations.createdAt)], limit: 100, with: { account: { columns: { code: true, name: true } }, createdBy: { columns: { name: true } }, adjustment: { columns: { reference: true, status: true } } } }),
    db.query.invoices.findMany({ where: eq(s.invoices.status, "PARTIALLY_PAID"), columns: { number: true, amount: true, currency: true }, with: { payments: { columns: { amount: true } }, application: { columns: { reference: true } } } }),
  ]);
  const name = new Map(accs.map((a) => [a.id, `${a.code} ${a.name}`]));
  const opts = accs.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>);
  return (
    <>
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Controls and adjustments</h1><p className="mt-1 max-w-3xl text-sm muted">Corrections, reconciliation differences and reversals are proposed by one person and approved by another (Finance and an administrator). Only approved ones are posted; the original entries always stay as they were.</p></div>

      <section className="card p-5" aria-labelledby="pend-h">
        <h2 id="pend-h" className="text-xl">Adjustment records</h2>
        <ul className="mt-3 grid gap-3">{list.map((a) => (
          <li key={a.id} className="rounded-xl border border-line p-4" data-testid="adjustment" data-ref={a.reference} data-status={a.status}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-semibold"><span className="font-mono">{a.reference}</span> · {KIND[a.kind]} · {date(a.entryDate)} · {a.currency}</p>
              <span className={`badge ${a.status === "PENDING" ? "bg-amber-50 text-amber-800" : a.status === "APPROVED" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{STATUS[a.status]}</span>
            </div>
            <p className="text-sm">{a.description}</p>
            <p className="text-sm"><span className="muted">Reason:</span> {a.reason}{a.relatedEntry ? ` · relates to ${a.relatedEntry.number}` : ""}</p>
            <table className="mt-2 w-full text-sm"><tbody>{a.lines.map((l, i) => <tr key={i}><td className="py-0.5 pr-3">{name.get(l.accountId)}</td><td className="py-0.5 pr-3 text-right tabular-nums">{Number(l.debit) ? `Dr ${money(l.debit, a.currency)}` : ""}</td><td className="py-0.5 text-right tabular-nums">{Number(l.credit) ? `Cr ${money(l.credit, a.currency)}` : ""}</td></tr>)}</tbody></table>
            <p className="mt-1 text-xs muted">Proposed by {a.initiatedBy.name} on {dateTime(a.createdAt)}{a.decidedBy ? ` · ${a.status === "APPROVED" ? "approved" : "rejected"} by ${a.decidedBy.name} on ${dateTime(a.decidedAt!)}${a.decisionNote ? ` (${a.decisionNote})` : ""}` : ""}{a.journalEntry ? ` · posted as ${a.journalEntry.number}` : ""}</p>
            {a.status === "PENDING" && (a.initiatedById === me.id
              ? <p className="mt-2 text-sm muted">You proposed this: someone else must approve or reject it.</p>
              : <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <ActionForm action={decideAdjustment} submit="Approve and post" className="grid gap-2"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="decision" value="approve" /></ActionForm>
                  <ActionForm action={decideAdjustment} submit="Reject" className="flex flex-wrap items-end gap-2" buttonClass="btn-ghost btn-sm"><input type="hidden" name="id" value={a.id} /><input type="hidden" name="decision" value="reject" /><div className="grow"><label className="label" htmlFor={`rj-${a.id}`}>Reason for rejecting</label><input id={`rj-${a.id}`} name="note" className="input" /></div></ActionForm>
                </div>)}
          </li>))}
          {!list.length && <li className="text-sm muted">No adjustments yet.</li>}
        </ul>
      </section>

      <section className="card p-5" aria-labelledby="new-h">
        <h2 id="new-h" className="text-xl">Propose an adjustment</h2>
        <ActionForm action={proposeAdjustment} submit="Propose adjustment" className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label" htmlFor="ad-k">Type</label><select id="ad-k" name="kind" className="input"><option value="CORRECTION">Correction of an error</option><option value="RECONCILIATION">Reconciliation difference</option><option value="OTHER">Other adjustment</option></select></div>
          <div><label className="label" htmlFor="ad-d">Date</label><input id="ad-d" name="entryDate" type="date" defaultValue={kigaliToday()} className="input" required /></div>
          <div><label className="label" htmlFor="ad-c">Currency</label><select id="ad-c" name="currency" className="input" defaultValue="RWF">{["RWF", "USD", "EUR", "GBP", "CAD"].map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label className="label" htmlFor="ad-rel">Corrects journal entry (optional)</label><input id="ad-rel" name="related" className="input" placeholder="JE-2026-0001" /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="ad-desc">Description</label><input id="ad-desc" name="description" className="input" required maxLength={300} /></div>
          <div className="sm:col-span-2"><label className="label" htmlFor="ad-r">Reason</label><input id="ad-r" name="reason" className="input" required maxLength={500} /></div>
          <fieldset className="grid gap-2 sm:col-span-2 lg:col-span-4"><legend className="label">Lines (debits must equal credits)</legend>
            {[0, 1, 2, 3].map((i) => <div key={i} className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_2fr]">
              <select name={`acc${i}`} aria-label={`Line ${i + 1} account`} className="input" defaultValue=""><option value="">Account…</option>{opts}</select>
              <input name={`dr${i}`} aria-label={`Line ${i + 1} debit`} inputMode="decimal" className="input" placeholder="Debit" />
              <input name={`cr${i}`} aria-label={`Line ${i + 1} credit`} inputMode="decimal" className="input" placeholder="Credit" />
              <input name={`memo${i}`} aria-label={`Line ${i + 1} memo`} className="input" placeholder="Memo (optional)" maxLength={120} />
            </div>)}
          </fieldset>
        </ActionForm>
      </section>

      <section className="card p-5" aria-labelledby="rc-h">
        <h2 id="rc-h" className="text-xl">Reconciliations</h2>
        <p className="mt-1 text-sm muted">Compare a bank, mobile money or cash count with the books on a date. A difference is recorded and can become an adjustment proposal.</p>
        <ActionForm action={recordReconciliation} submit="Record reconciliation" className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label" htmlFor="rc-a">Account</label><select id="rc-a" name="accountId" className="input" required>{accs.filter((a) => a.cash).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
          <div><label className="label" htmlFor="rc-d">Statement date</label><input id="rc-d" name="asOf" type="date" defaultValue={kigaliToday()} className="input" required /></div>
          <div><label className="label" htmlFor="rc-c">Currency</label><select id="rc-c" name="currency" className="input" defaultValue="RWF">{["RWF", "USD", "EUR", "GBP", "CAD"].map((c) => <option key={c}>{c}</option>)}</select></div>
          <div><label className="label" htmlFor="rc-b">Balance on the statement</label><input id="rc-b" name="statementBalance" inputMode="decimal" className="input" required /></div>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="propose" className="size-4 accent-brand" /> Propose an adjustment for any difference, against:</label>
          <div className="sm:col-span-2"><label className="sr-only" htmlFor="rc-ca">Account for the difference</label><select id="rc-ca" name="counterAccountId" className="input" defaultValue={accs.find((a) => a.code === "5600")?.id}>{opts}</select></div>
          <div className="sm:col-span-2 lg:col-span-4"><label className="label" htmlFor="rc-n">Note</label><input id="rc-n" name="note" className="input" maxLength={500} /></div>
        </ActionForm>
        <ul className="mt-4 divide-y divide-line text-sm">{recs.map((r) => <li key={r.id} className="py-2" data-testid="reconciliation">{date(r.asOf)} · {r.account.code} {r.account.name}: statement {money(r.statementBalance, r.currency)}, books {money(r.systemBalance, r.currency)}, <strong>difference {money(r.difference, r.currency)}</strong> · {r.createdBy.name}{r.adjustment ? ` · adjustment ${r.adjustment.reference} (${STATUS[r.adjustment.status].toLowerCase()})` : ""}{r.note ? ` · ${r.note}` : ""}</li>)}</ul>
      </section>

      <section className="card p-5" aria-labelledby="ob-h">
        <h2 id="ob-h" className="text-xl">Outstanding balances to follow up</h2>
        <p className="mt-1 text-sm muted">Partly paid client invoices (from operations; income is booked when money is received).</p>
        <ul className="mt-2 divide-y divide-line text-sm">{invoices.map((i) => { const left = Math.round(Number(i.amount) * 100) - i.payments.reduce((n, p) => n + Math.round(Number(p.amount) * 100), 0); return <li key={i.number} className="flex justify-between py-2"><span>{i.number} · {i.application.reference}</span><span className="tabular-nums">{fmtAmount(left, i.currency)} still due</span></li>; })}</ul>
        {!invoices.length && <p className="mt-2 text-sm muted">No partly paid invoices.</p>}
      </section>
    </>
  );
}

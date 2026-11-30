import Link from "next/link";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { instalmentTable } from "@/lib/consultant-payments";
import { SUBMISSION_STATUS } from "@/lib/payment-allocation";
import { rateAt, rateMoment } from "@/lib/fx";
import { amountText, convert, rateText, toRwf } from "@/lib/fx-calc";
import { PAYMENT_METHOD_LABEL } from "@/lib/finance";
import { date, dateTime, money } from "@/lib/format";
import type { FeePlan } from "@/lib/fees";
import { ActionForm } from "@/components/action-form";
import { approveEntry, rejectEntry, requestEntryCorrection } from "./actions";

export const metadata = { title: "Pending payment approvals" };
const TABS = [["pending", "Pending approval", ["PENDING"]], ["correction", "Correction required", ["CORRECTION"]], ["approved", "Approved", ["APPROVED"]], ["rejected", "Rejected", ["REJECTED"]]] as const;

export default async function PaymentApprovals({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser(["FINANCE", "ADMIN"], "/staff/payment-approvals");
  const want = (await searchParams).tab;
  const tab = TABS.find((t) => t[0] === want) ?? TABS[0];
  const rows = await db.query.paymentSubmissions.findMany({
    where: and(eq(s.paymentSubmissions.source, "CONSULTANT"), inArray(s.paymentSubmissions.status, [...tab[2]])),
    orderBy: [tab[0] === "pending" ? asc(s.paymentSubmissions.createdAt) : desc(s.paymentSubmissions.reviewedAt)], limit: 100,
    with: { application: { with: { client: { columns: { name: true, email: true } }, consultant: { columns: { name: true } } } }, submittedBy: { columns: { name: true, employeeNumber: true } }, reviewedBy: { columns: { name: true } } },
  });
  const cards = await Promise.all(rows.map(async (x) => {
    const plan = x.application.feePlan as FeePlan | null;
    const currency = x.originalCurrency ?? plan?.currency ?? "RWF", orig = Math.round(Number(x.originalAmount ?? x.amount) * 100);
    if (x.status !== "PENDING") return { x, plan, currency, orig, t: null, rec: null, recInv: null };
    const m = rateMoment(x.paidAt);
    const [t, rec, recInv] = await Promise.all([instalmentTable(x.applicationId), rateAt(db, currency, m), plan ? rateAt(db, plan.currency, m) : Promise.resolve(null)]);
    return { x, plan, currency, orig, t, rec, recInv };
  }));
  return (
    <div className="grid gap-5">
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Pending payment approvals</h1><p className="mt-1 max-w-3xl text-sm muted">Payments consultants recorded for existing clients. Only approved payments count in balances, instalments, reports and the books. The exchange rate applied is the one recorded for the payment date, never today&apos;s.</p></div>
      <nav aria-label="Status" className="flex flex-wrap gap-1">{TABS.map(([k, l]) => <Link key={k} href={`/staff/payment-approvals?tab=${k}`} aria-current={k === tab[0] ? "page" : undefined} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${k === tab[0] ? "bg-brand text-white" : "bg-white text-brand hover:bg-mist"}`}>{l}</Link>)}</nav>
      {cards.map(({ x, plan, currency, orig, t, rec, recInv }) => {
        const own = x.submittedById === user.id;
        const sameCur = !plan || plan.currency === currency;
        const rwf = rec ? toRwf(orig, rec.rate) : null;
        const counts = !plan || !rec ? null : sameCur ? orig : recInv ? convert(orig, rec.rate, recInv.rate) : null;
        return (
          <article key={x.id} className="card p-5" data-testid="approval-card" data-ref={x.submissionRef}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-display text-xl font-extrabold">{amountText(orig, currency)}</p>
                <p className="text-sm"><strong>{x.application.client.name}</strong> ({x.application.client.email}) · <Link className="text-brand underline" href={`/staff/applications/${x.applicationId}`}>{x.application.reference}</Link> · {(x.application.selection as { title?: string }).title}</p>
                <p className="text-xs muted"><span className="font-mono">{x.submissionRef}</span> · recorded by {x.submittedBy.name} {x.submittedBy.employeeNumber ?? ""} on {dateTime(x.createdAt)} · assigned consultant: {x.application.consultant?.name ?? "none"}</p>
              </div>
              <span className="badge bg-blue-50 text-brand">{SUBMISSION_STATUS[x.status]}</span>
            </div>
            <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
              <div><dt className="text-xs muted">Payment date</dt><dd className="font-semibold">{date(x.paidAt)}</dd></div>
              <div><dt className="text-xs muted">Method</dt><dd className="font-semibold">{PAYMENT_METHOD_LABEL[x.method]}</dd></div>
              <div><dt className="text-xs muted">Transaction reference</dt><dd className="font-semibold">{x.reference}</dd></div>
              <div><dt className="text-xs muted">Instalment</dt><dd className="font-semibold">{x.instalmentIndex !== null && plan?.installments[x.instalmentIndex] ? `${x.instalmentIndex + 1}: ${plan.installments[x.instalmentIndex].label}` : "Not chosen"}</dd></div>
              <div><dt className="text-xs muted">Original amount</dt><dd className="font-semibold">{amountText(orig, currency)}</dd></div>
              <div><dt className="text-xs muted">Exchange rate applied</dt><dd className="font-semibold" data-testid="approval-rate">{x.exchangeRate ? rateText(currency, x.exchangeRate) : currency === "RWF" ? "Not needed (RWF)" : rec ? `${rateText(currency, rec.rate)} (in effect on ${date(x.paidAt)})` : <span className="text-red-700">No rate recorded for {date(x.paidAt)}</span>}</dd></div>
              <div><dt className="text-xs muted">RWF equivalent</dt><dd className="font-semibold" data-testid="approval-rwf">{x.rwfAmount ? amountText(Math.round(Number(x.rwfAmount) * 100), "RWF") : rwf !== null ? amountText(rwf, "RWF") : "-"}</dd></div>
              <div><dt className="text-xs muted">Counts on the schedule as</dt><dd className="font-semibold">{plan && counts !== null ? money((counts / 100).toFixed(2), plan.currency) : "-"}</dd></div>
            </dl>
            {x.consultantNote && <p className="mt-2 rounded-lg bg-mist p-2 text-sm"><span className="muted">Consultant&apos;s comments:</span> {x.consultantNote}</p>}
            {x.proofKey ? <p className="mt-2 text-sm"><a className="font-semibold text-brand underline" href={`/staff/viewer/submission/${x.id}`}>View receipt or evidence ({x.proofName})</a></p> : <p className="mt-2 text-sm text-amber-800">No evidence attached.</p>}
            {x.rateNote && <p className="mt-2 text-sm"><span className="muted">Rate set by Finance:</span> {x.rateNote}</p>}
            {x.status === "CORRECTION" && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm">Correction asked by {x.reviewedBy?.name}: {x.correctionNote}</p>}
            {x.status === "REJECTED" && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm">Rejected by {x.reviewedBy?.name}: {x.rejectionReason}</p>}
            {t && t.rows.length > 0 && (
              <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[620px] text-sm"><caption className="text-left text-xs muted">Schedule now (approved payments only)</caption>
                <thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-1 pr-3">No.</th><th className="py-1 pr-3">Instalment</th><th className="py-1 pr-3 text-right">Expected</th><th className="py-1 pr-3 text-right">Paid</th><th className="py-1 pr-3 text-right">Remaining</th><th className="py-1 pr-3">Due</th><th className="py-1">Status</th></tr></thead>
                <tbody className="divide-y divide-line">{t.rows.map((r) => <tr key={r.index} className={r.index === x.instalmentIndex ? "bg-gold/10 font-semibold" : ""}><td className="py-1 pr-3">{r.index + 1}</td><td className="py-1 pr-3">{r.label}</td><td className="py-1 pr-3 text-right">{money((r.expected / 100).toFixed(2), plan!.currency)}</td><td className="py-1 pr-3 text-right">{money((r.paid / 100).toFixed(2), plan!.currency)}</td><td className="py-1 pr-3 text-right">{money((r.remaining / 100).toFixed(2), plan!.currency)}</td><td className="py-1 pr-3">{r.dueDate ? date(r.dueDate) : "-"}</td><td className="py-1">{r.status}</td></tr>)}</tbody></table></div>)}
            {x.history.length > 0 && <details className="mt-2 text-sm"><summary className="cursor-pointer font-semibold text-brand">History ({x.history.length})</summary><ol className="mt-1 grid gap-1">{x.history.map((h, i) => <li key={i}><span className="muted">{dateTime(new Date(h.at))}</span> · {h.by} {h.action}{h.note ? `: ${h.note}` : ""}{h.changes && Object.keys(h.changes).length ? ` (changed ${Object.entries(h.changes).map(([k, [a, b]]) => `${k} ${String(a)} → ${String(b)}`).join(", ")})` : ""}</li>)}</ol></details>}
            {x.status === "PENDING" && (own ? <p className="mt-3 text-sm font-semibold text-amber-800">You recorded this payment, so another Finance member or administrator must review it.</p> : (
              <div className="mt-4 grid gap-3 border-t border-line pt-4 lg:grid-cols-3">
                <ActionForm action={approveEntry} submit="Approve payment" className="grid gap-2 lg:col-span-3">
                  <input type="hidden" name="id" value={x.id} />
                  <div className="grid gap-2 sm:grid-cols-3">
                    {plan && <div><label className="label" htmlFor={`ap-i-${x.id}`}>Count it on instalment</label><select id={`ap-i-${x.id}`} name="instalment" className="input" defaultValue={x.instalmentIndex ?? 0}>{plan.installments.map((r, i) => <option key={i} value={i}>{i + 1}: {r.label}</option>)}</select></div>}
                    {(currency !== "RWF" || !sameCur) && <div><label className="label" htmlFor={`ap-r-${x.id}`}>{rec ? `Use another ${currency} rate (optional)` : `${currency} rate on ${date(x.paidAt)} (required)`}</label><input id={`ap-r-${x.id}`} name="manualRate" inputMode="decimal" className="input" placeholder="RWF for 1 unit" /></div>}
                    {!sameCur && plan && plan.currency !== "RWF" && <div><label className="label" htmlFor={`ap-ri-${x.id}`}>{recInv ? `Use another ${plan.currency} rate (optional)` : `${plan.currency} rate on ${date(x.paidAt)} (required)`}</label><input id={`ap-ri-${x.id}`} name="manualInvoiceRate" inputMode="decimal" className="input" placeholder="RWF for 1 unit" /></div>}
                  </div>
                  {(currency !== "RWF" || !sameCur) && <div><label className="label" htmlFor={`ap-n-${x.id}`}>Where an entered rate comes from (needed only if you enter one)</label><input id={`ap-n-${x.id}`} name="rateNote" className="input" maxLength={500} /></div>}
                  {!plan && <p className="text-sm text-amber-800">Set this client&apos;s fee schedule on the application first.</p>}
                </ActionForm>
                <details><summary className="cursor-pointer text-sm font-semibold text-brand">Request a correction</summary>
                  <ActionForm action={requestEntryCorrection} submit="Send back for correction" className="mt-2 grid gap-2" buttonClass="btn-ghost btn-sm justify-self-start"><input type="hidden" name="id" value={x.id} /><label className="label" htmlFor={`rc-${x.id}`}>What to correct or add</label><textarea id={`rc-${x.id}`} name="note" rows={2} className="input" required maxLength={1000} /></ActionForm></details>
                <details><summary className="cursor-pointer text-sm font-semibold text-red-700">Reject</summary>
                  <ActionForm action={rejectEntry} submit="Reject payment" className="mt-2 grid gap-2" buttonClass="btn-ghost btn-sm justify-self-start"><input type="hidden" name="id" value={x.id} /><label className="label" htmlFor={`rj-${x.id}`}>Reason</label><textarea id={`rj-${x.id}`} name="reason" rows={2} className="input" required maxLength={1000} /></ActionForm></details>
              </div>))}
          </article>
        );
      })}
      {!cards.length && <p className="card p-5 text-sm muted">Nothing here.</p>}
    </div>
  );
}

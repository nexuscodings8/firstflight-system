import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { instalmentTable, mayRecord, searchClients } from "@/lib/consultant-payments";
import { SUBMISSION_STATUS } from "@/lib/payment-allocation";
import { amountText } from "@/lib/fx-calc";
import { PAYMENT_METHOD_LABEL } from "@/lib/finance";
import { date, dateTime, money } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { recordClientPayment, resubmitClientPayment } from "./actions";

export const metadata = { title: "Record client payment" };
const kigaliToday = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const BADGE: Record<string, string> = { PENDING: "bg-blue-50 text-brand", CORRECTION: "bg-amber-50 text-amber-800", APPROVED: "bg-emerald-50 text-emerald-700", REJECTED: "bg-red-50 text-red-700" };
type Sub = typeof s.paymentSubmissions.$inferSelect;

async function EntryForm({ appId, currency, edit }: { appId: string; currency: string; edit?: Sub }) {
  const [t, curs] = await Promise.all([instalmentTable(appId), db.select().from(s.currencies).where(eq(s.currencies.active, true)).orderBy(asc(s.currencies.code))]);
  const pick = edit?.instalmentIndex ?? t.rows.find((r) => r.remaining > 0)?.index ?? 0;
  return (
    <ActionForm action={edit ? resubmitClientPayment : recordClientPayment} submit={edit ? "Correct and resubmit" : "Submit for Finance approval"} className="grid gap-4" resetOnSuccess={!edit}>
      {edit ? <input type="hidden" name="id" value={edit.id} /> : <input type="hidden" name="applicationId" value={appId} />}
      <fieldset className="grid gap-2"><legend className="label">Instalment this payment belongs to</legend>
        {t.rows.length ? (
          <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full min-w-[720px] text-sm" data-testid="instalment-table">
            <thead className="bg-mist text-left text-xs uppercase tracking-wide muted"><tr><th className="p-2" /><th className="p-2">No.</th><th className="p-2">Instalment</th><th className="p-2 text-right">Expected</th><th className="p-2 text-right">Approved paid</th><th className="p-2 text-right">Remaining</th><th className="p-2">Due</th><th className="p-2">Status</th></tr></thead>
            <tbody className="divide-y divide-line">{t.rows.map((r) => (
              <tr key={r.index} data-testid="instalment-option">
                <td className="p-2"><input type="radio" name="instalment" value={r.index} defaultChecked={r.index === pick} id={`inst-${r.index}`} className="accent-brand" aria-label={`Instalment ${r.index + 1}: ${r.label}`} /></td>
                <td className="p-2">{r.index + 1}</td><td className="p-2"><label htmlFor={`inst-${r.index}`}>{r.label}</label></td>
                <td className="p-2 text-right tabular-nums">{money((r.expected / 100).toFixed(2), currency)}</td><td className="p-2 text-right tabular-nums">{money((r.paid / 100).toFixed(2), currency)}</td>
                <td className="p-2 text-right font-semibold tabular-nums">{money((r.remaining / 100).toFixed(2), currency)}</td><td className="p-2">{r.dueDate ? date(r.dueDate) : "-"}</td><td className="p-2">{r.status}</td>
              </tr>))}</tbody></table></div>
        ) : <p className="rounded-lg bg-amber-50 p-2 text-sm text-amber-900">This client has no fee schedule yet. You can still record the payment; Finance chooses the instalment when they set the schedule and approve it.<input type="hidden" name="instalment" value="none" /></p>}
        <p className="text-xs muted">Enter what the client actually paid, even if it&apos;s part of an instalment, more than it, late, or for an older service. Finance reviews any difference; the schedule itself isn&apos;t changed.</p>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label className="label" htmlFor="cp-amt">Amount received</label><input id="cp-amt" name="amount" inputMode="decimal" className="input" required defaultValue={edit?.originalAmount ?? ""} /></div>
        <div><label className="label" htmlFor="cp-cur">Currency</label><select id="cp-cur" name="currency" className="input" defaultValue={edit?.originalCurrency ?? currency}>{curs.map((c) => <option key={c.code} value={c.code}>{c.code} ({c.name})</option>)}</select></div>
        <div><label className="label" htmlFor="cp-date">Date the client paid</label><input id="cp-date" name="paidAt" type="date" className="input" required max={kigaliToday()} defaultValue={edit ? new Date(+edit.paidAt + 2 * 3_600_000).toISOString().slice(0, 10) : ""} /></div>
        <div><label className="label" htmlFor="cp-m">Payment method</label><select id="cp-m" name="method" className="input" defaultValue={edit?.method ?? "MOBILE_MONEY"}>{(["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "CARD"] as const).map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>)}</select></div>
        <div className="sm:col-span-2"><label className="label" htmlFor="cp-ref">Transaction reference or payment description</label><input id="cp-ref" name="reference" className="input" required maxLength={80} defaultValue={edit?.reference ?? ""} placeholder="e.g. MoMo ID, bank reference, office cash receipt no." /></div>
        <div className="sm:col-span-3"><label className="label" htmlFor="cp-ev">Receipt or evidence (PDF, JPG or PNG; optional{edit?.proofName ? `; current: ${edit.proofName}` : ""})</label><input id="cp-ev" name="evidence" type="file" accept="application/pdf,image/jpeg,image/png" className="input" /></div>
        <div className="sm:col-span-3"><label className="label" htmlFor="cp-c">Comments for Finance (optional)</label><textarea id="cp-c" name="comment" rows={2} className="input" maxLength={2000} defaultValue={edit?.consultantNote ?? ""} /></div>
      </div>
      <p className="text-xs muted">Finance or an administrator checks it and applies the exchange rate of the payment date. It isn&apos;t counted in the client&apos;s balance until it&apos;s approved.</p>
    </ActionForm>
  );
}

export default async function RecordPaymentPage({ searchParams }: { searchParams: Promise<{ q?: string; app?: string; edit?: string }> }) {
  const user = await requireUser(["CONSULTANT", "ADMIN"], "/staff/record-payment");
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 80);
  const app = sp.app ? await db.query.applications.findFirst({ where: eq(s.applications.id, sp.app), with: { client: { columns: { name: true, email: true } }, invoices: { columns: { currency: true } } } }) : null;
  if (app && !mayRecord(user, app)) notFound();
  const edit = sp.edit ? await db.query.paymentSubmissions.findFirst({ where: and(eq(s.paymentSubmissions.id, sp.edit), eq(s.paymentSubmissions.submittedById, user.id)), with: { application: { with: { client: { columns: { name: true } } } } } }) : null;
  const results = !app && !edit ? await searchClients(user, q) : [];
  const mine = await db.query.paymentSubmissions.findMany({ where: and(eq(s.paymentSubmissions.source, "CONSULTANT"), eq(s.paymentSubmissions.submittedById, user.id)), orderBy: [desc(s.paymentSubmissions.createdAt)], limit: 50, with: { application: { columns: { id: true, reference: true }, with: { client: { columns: { name: true } } } } } });
  const planCur = (a: { feePlan: unknown; invoices: { currency: string }[] }) => (a.feePlan as { currency?: string } | null)?.currency ?? a.invoices[0]?.currency ?? "RWF";
  return (
    <div className="grid gap-6">
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Record client payment</h1><p className="mt-1 max-w-3xl text-sm muted">For payments an existing client made to you or the office, including before the platform. Finance or an administrator approves each one before it counts; you can&apos;t approve your own.</p></div>

      {edit ? (
        <section className="card p-5" aria-labelledby="ed-h">
          <h2 id="ed-h" className="text-xl">Correct {edit.submissionRef} · {edit.application.client.name} ({edit.application.reference})</h2>
          {edit.status === "CORRECTION" ? <><p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900" data-testid="correction-note">Finance asked: {edit.correctionNote}</p><div className="mt-3"><EntryForm appId={edit.applicationId} currency={edit.originalCurrency ?? "RWF"} edit={edit} /></div></>
            : <p className="mt-2 text-sm muted">This payment is {SUBMISSION_STATUS[edit.status].toLowerCase()} and can&apos;t be changed.</p>}
        </section>
      ) : app ? (
        <section className="card p-5" aria-labelledby="rp-h">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 id="rp-h" className="text-xl">{app.client.name} · {app.reference}</h2><Link className="text-sm text-brand underline" href="/staff/record-payment">Choose another client</Link></div>
          <p className="text-sm muted">{app.client.email} · {(app.selection as { title?: string }).title}</p>
          <div className="mt-4"><EntryForm appId={app.id} currency={planCur(app)} /></div>
        </section>
      ) : (
        <section className="card p-5" aria-labelledby="sr-h">
          <h2 id="sr-h" className="text-xl">Find the client</h2>
          <form className="mt-3 flex flex-wrap items-end gap-2" method="get"><div className="min-w-64 flex-1"><label className="label" htmlFor="sr-q">Name, email, phone or application reference</label><input id="sr-q" name="q" defaultValue={q} className="input" /></div><button className="btn-primary btn-sm">Search</button></form>
          <ul className="mt-3 divide-y divide-line">{results.map((r) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" data-testid="client-result"><span><strong>{r.clientName}</strong> · {r.clientEmail} · <span className="font-mono text-xs">{r.reference}</span> · {(r.selection as { title?: string }).title} <span className="muted">({r.status.toLowerCase().replace("_", " ")})</span></span><Link className="btn-ghost btn-sm" href={`/staff/record-payment?app=${r.id}`}>Record a payment</Link></li>)}</ul>
          {!results.length && <p className="mt-2 text-sm muted">{user.role === "CONSULTANT" ? "No matching clients assigned to you." : "No matching clients."}</p>}
        </section>
      )}

      <section className="card overflow-x-auto p-5" aria-labelledby="mine-h">
        <h2 id="mine-h" className="text-xl">Payments I recorded</h2>
        <table className="mt-3 w-full min-w-[760px] text-sm"><thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Reference</th><th className="py-2 pr-3">Client</th><th className="py-2 pr-3 text-right">Amount</th><th className="py-2 pr-3">Paid</th><th className="py-2 pr-3">Status</th><th className="py-2" /></tr></thead>
          <tbody className="divide-y divide-line">{mine.map((x) => (
            <tr key={x.id} data-testid="my-entry" data-ref={x.submissionRef}>
              <td className="py-2 pr-3"><span className="font-mono text-xs">{x.submissionRef}</span><span className="block text-xs muted">{x.reference} · {dateTime(x.createdAt)}</span></td>
              <td className="py-2 pr-3">{x.application.client.name} · <Link className="text-brand underline" href={`/staff/applications/${x.application.id}`}>{x.application.reference}</Link>{x.instalmentIndex !== null ? ` · instalment ${x.instalmentIndex + 1}` : ""}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{amountText(Math.round(Number(x.originalAmount ?? x.amount) * 100), x.originalCurrency ?? "")}{x.rwfAmount && x.originalCurrency !== "RWF" ? <span className="block text-xs muted">{amountText(Math.round(Number(x.rwfAmount) * 100), "RWF")}</span> : null}</td>
              <td className="py-2 pr-3">{date(x.paidAt)}</td>
              <td className="py-2 pr-3"><span className={`badge ${BADGE[x.status]}`}>{SUBMISSION_STATUS[x.status]}</span>{x.status === "CORRECTION" && <span className="block text-xs text-amber-800">{x.correctionNote}</span>}{x.status === "REJECTED" && <span className="block text-xs text-red-700">{x.rejectionReason}</span>}</td>
              <td className="py-2">{x.status === "CORRECTION" ? <Link className="btn-ghost btn-sm" href={`/staff/record-payment?edit=${x.id}`}>Correct it</Link> : x.status === "REJECTED" ? <Link className="text-sm text-brand underline" href={`/staff/record-payment?app=${x.application.id}`}>Record a corrected payment</Link> : x.proofKey ? <a className="text-sm text-brand underline" href={`/staff/viewer/submission/${x.id}`}>Evidence</a> : null}</td>
            </tr>))}</tbody></table>
        {!mine.length && <p className="mt-2 text-sm muted">You haven&apos;t recorded any payments yet.</p>}
      </section>
    </div>
  );
}

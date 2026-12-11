// Existing clients (served before the platform): what is on file from before, what is still missing, and forms to
// add it later. Statuses: Available, Not yet uploaded, Not applicable, Pending verification (previous payments until
// Finance validates them).
import { addPaymentEvidence, addPreviousDocument, recordPreviousPayment } from "@/app/previous-record-actions";
import type { FullApplication } from "@/lib/applications";
import { PAYMENT_METHOD_LABEL } from "@/lib/finance";
import { date, money } from "@/lib/format";
import { NO_REFERENCE_NOTE, RECORD_STATUS_LABEL, type RecordStatus, documentStatuses, paymentStatus, recordApplies } from "@/lib/previous-records";
import { ActionForm } from "./action-form";

const TONE: Record<RecordStatus, string> = {
  AVAILABLE: "bg-emerald-50 text-emerald-700", NOT_UPLOADED: "bg-amber-50 text-amber-800", NOT_APPLICABLE: "bg-slate-100 text-slate-600",
  PENDING_VERIFICATION: "bg-sky-50 text-sky-800", REJECTED: "bg-red-50 text-red-700",
};
const Badge = ({ st }: { st: RecordStatus }) => <span className={`badge ${TONE[st]}`} data-testid="record-status">{RECORD_STATUS_LABEL[st]}</span>;
const fileCls = "block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-mist file:px-3 file:py-2 file:font-semibold file:text-brand";
const DATE_LABEL = { CONTRACT: "Date it was signed", OFFER_LETTER: "Date on the letter (if known)", VISA: "Date it was issued (if known)" } as const;

export function PreviousRecordsPanel({ app, canWork }: { app: FullApplication; canWork: boolean }) {
  if (app.origin !== "EXISTING") return null;
  const docs = documentStatuses(app);
  const ev = new Set(app.caseFiles.map((f) => f.id));
  const open = canWork && (app.status === "ACTIVE" || app.status === "COMPLETED");
  const paymentsApply = recordApplies("PAYMENT", app.stage, app.service);
  const currency = (app.feePlan as { currency?: string } | null)?.currency ?? "USD";
  return (
    <section id="previous-records" className="card p-6" data-testid="previous-records">
      <h2 className="text-xl">Records from before the platform</h2>
      <p className="mt-1 text-sm muted">This client was served before the platform, so documents and payment evidence were optional at registration. Add what is missing here when it becomes available{open ? "" : " (the assigned consultant or an administrator can add them)"}.</p>

      <h3 className="mt-4 text-base">Documents</h3>
      <ul className="mt-2 grid gap-2">
        {docs.map((d) => (
          <li key={d.kind} className="rounded-xl border border-line p-3" data-testid={`record-${d.kind}`}>
            <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{d.label}</span><Badge st={d.status} /></div>
            {d.status === "NOT_UPLOADED" && open && (
              <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-brand">Add the {d.label.toLowerCase()}</summary>
                <ActionForm action={addPreviousDocument} submit={`Add ${d.label.toLowerCase()}`} className="mt-2 grid gap-3 sm:grid-cols-2" buttonClass="btn-primary btn-sm justify-self-start" resetOnSuccess>
                  <input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="kind" value={d.kind} />
                  <div><label className="label" htmlFor={`pr-f-${d.kind}`}>File (PDF, JPG or PNG)</label><input id={`pr-f-${d.kind}`} name="file" type="file" required accept="application/pdf,image/jpeg,image/png" className={fileCls} /></div>
                  <div><label className="label" htmlFor={`pr-d-${d.kind}`}>{DATE_LABEL[d.kind]}</label><input id={`pr-d-${d.kind}`} name="date" type="date" required={d.kind === "CONTRACT"} className="input" /></div>
                </ActionForm>
              </details>
            )}
          </li>
        ))}
      </ul>

      <h3 className="mt-5 text-base">Previous payments</h3>
      {!paymentsApply ? <p className="text-sm muted" data-testid="payments-na">Not applicable: the client hadn&apos;t paid anything at this stage.</p> : (
        <>
          {!app.historicalPayments.length && <p className="text-sm muted">None recorded yet.</p>}
          <ul className="mt-2 grid gap-2">
            {app.historicalPayments.map((h) => {
              const evidence: RecordStatus = h.evidenceFileId && ev.has(h.evidenceFileId) ? "AVAILABLE" : "NOT_UPLOADED";
              return (
                <li key={h.id} className="rounded-xl border border-line p-3" data-testid="previous-payment-record">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{money(h.amount, h.currency)} · {PAYMENT_METHOD_LABEL[h.method]} · {h.reference} · paid {date(h.paidAt)}</span>
                    <Badge st={paymentStatus(h)} />
                  </div>
                  <p className="mt-1 text-sm">{h.status === "VALIDATED" ? "Validated by Finance: it counts towards the fee." : h.status === "REJECTED" ? `Not counted${h.decisionNote ? `: ${h.decisionNote}` : "."}` : "Recorded by staff, not yet checked by Finance: it doesn't count towards the fee until Finance validates it."}
                    {" "}Evidence: <span data-testid="evidence-status">{RECORD_STATUS_LABEL[evidence].toLowerCase()}</span>.{h.note === NO_REFERENCE_NOTE ? " No receipt or transaction number was available." : ""}</p>
                  {evidence === "AVAILABLE" && <a className="text-sm font-semibold text-brand underline" href={`/staff/viewer/case/${h.evidenceFileId}`}>View evidence</a>}
                  {evidence === "NOT_UPLOADED" && open && h.status !== "REJECTED" && (
                    <details className="mt-2"><summary className="cursor-pointer text-sm font-semibold text-brand">Add evidence</summary>
                      <ActionForm action={addPaymentEvidence} submit="Add evidence" className="mt-2 flex flex-wrap items-end gap-3" buttonClass="btn-primary btn-sm" resetOnSuccess>
                        <input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="paymentId" value={h.id} />
                        <div><label className="label" htmlFor={`pe-${h.id}`}>Evidence (receipt, statement or message)</label><input id={`pe-${h.id}`} name="file" type="file" required accept="application/pdf,image/jpeg,image/png" className={fileCls} /></div>
                      </ActionForm>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
          {open && (
            <details className="mt-3 rounded-xl bg-mist p-4"><summary className="cursor-pointer font-semibold text-brand">Record a previous payment</summary>
              <p className="mt-2 text-sm muted">From the records you have. Evidence and the reference are optional; Finance checks the payment before it counts.</p>
              <ActionForm action={recordPreviousPayment} submit="Record payment" className="mt-3 grid gap-3 sm:grid-cols-3" buttonClass="btn-primary btn-sm justify-self-start" resetOnSuccess>
                <input type="hidden" name="applicationId" value={app.id} />
                <div><label className="label" htmlFor="pp-amt">Amount</label><input id="pp-amt" name="amount" inputMode="decimal" required className="input" /></div>
                <div><label className="label" htmlFor="pp-cur">Currency</label><select id="pp-cur" name="currency" className="input" defaultValue={currency}>{["USD", "EUR", "RWF", "GBP", "CAD"].map((c) => <option key={c}>{c}</option>)}</select></div>
                <div><label className="label" htmlFor="pp-date">Date paid</label><input id="pp-date" name="paidOn" type="date" required className="input" /></div>
                <div><label className="label" htmlFor="pp-m">Paid by</label><select id="pp-m" name="method" required className="input" defaultValue=""><option value="" disabled>Choose…</option>{["CASH", "BANK_TRANSFER", "MOBILE_MONEY", "CARD"].map((m) => <option key={m} value={m}>{PAYMENT_METHOD_LABEL[m]}</option>)}</select></div>
                <div><label className="label" htmlFor="pp-ref">Reference (if known)</label><input id="pp-ref" name="reference" maxLength={80} className="input" /></div>
                <div><label className="label" htmlFor="pp-file">Evidence (optional)</label><input id="pp-file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" className={fileCls} /></div>
              </ActionForm>
            </details>
          )}
        </>
      )}
    </section>
  );
}

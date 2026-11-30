// One refund request on the staff Refunds page (controlled process). Finance and administrators see the money
// breakdown, the client's signed form and the actions for the current step; consultants see the status only.
import { recordRefundPayout, refundFinalDecision, refundInitialDecision, startFinalReview, startRefundPayment } from "@/app/staff/(app)/finance/refund-actions";
import { PAYMENT_METHOD_LABEL } from "@/lib/finance";
import { date, dateTime, money } from "@/lib/format";
import { ActionForm } from "./action-form";

type Doc = { key: string; name: string; mime: string; at: string };
type Part = { amount: string; dueDate: string; paidAt?: string; reference?: string; method?: string };
export type StaffRefund = {
  id: string; state: string; currency: string | null; amountPaid: string | null; deductions: { reason: string; amount: string }[] | null; totalDeductions: string | null; finalAmount: string | null;
  paymentSchedule: Part[] | null; payoutMethod: string | null; accountName: string | null; accountDetails: string | null; signedFormKey: string | null; signedFormName: string | null;
  supportingDocs: Doc[] | null; initialDecisionNote: string | null; initialDecidedAt: Date | null; formReviewNote: string | null; formReviewedAt: Date | null; formSubmittedAt: Date | null; receiptNumber: string | null; holdStage: string | null;
  initialDecidedBy?: { name: string } | null; formReviewedBy?: { name: string } | null;
};

export function RefundStaffDetails({ r, money: seeMoney }: { r: StaffRefund; money: boolean }) {
  const c = r.currency ?? "USD";
  return (
    <div className="mt-3 grid gap-3 text-sm">
      {r.initialDecidedAt && <p><span className="font-semibold">Initial review:</span> {r.state === "REJECTED" && !r.formSubmittedAt ? "rejected" : "accepted"} by {r.initialDecidedBy?.name ?? "staff"} on {dateTime(r.initialDecidedAt)}{r.initialDecisionNote ? `: ${r.initialDecisionNote}` : ""}</p>}
      {r.formReviewedAt && <p><span className="font-semibold">Final review:</span> {r.formReviewedBy?.name ?? "staff"} on {dateTime(r.formReviewedAt)}{r.formReviewNote ? `: ${r.formReviewNote}` : ""}</p>}
      {seeMoney && (
        <dl className="grid gap-x-6 gap-y-1 rounded-xl bg-mist p-3 sm:grid-cols-2" data-testid="refund-breakdown">
          <div><dt className="inline muted">Total of approved payments: </dt><dd className="inline font-semibold" data-testid="refund-paid">{money(r.amountPaid, c) ?? "-"}</dd></div>
          <div><dt className="inline muted">Total deductions: </dt><dd className="inline font-semibold">{r.totalDeductions ? money(r.totalDeductions, c) : "not set yet"}</dd></div>
          {(r.deductions ?? []).map((d, i) => <div key={i} className="sm:col-span-2"><dt className="inline muted">Deduction: {d.reason} </dt><dd className="inline font-semibold">− {money(d.amount, c)}</dd></div>)}
          <div><dt className="inline muted">Final refund: </dt><dd className="inline font-semibold" data-testid="refund-final">{r.finalAmount ? money(r.finalAmount, c) : "not set yet"}</dd></div>
          {r.payoutMethod && <div><dt className="inline muted">Pay to: </dt><dd className="inline font-semibold">{PAYMENT_METHOD_LABEL[r.payoutMethod as keyof typeof PAYMENT_METHOD_LABEL]} · {r.accountName} · {r.accountDetails}</dd></div>}
          {(r.paymentSchedule ?? []).length > 0 && <div className="sm:col-span-2"><dt className="muted">Payment schedule</dt><dd><ul>{r.paymentSchedule!.map((p, i) => <li key={i}>{i + 1}. {money(p.amount, c)} planned {p.dueDate}{p.paidAt ? ` · paid ${p.paidAt}, ${p.method ? PAYMENT_METHOD_LABEL[p.method as keyof typeof PAYMENT_METHOD_LABEL] : ""} ${p.reference}` : ""}</li>)}</ul></dd></div>}
        </dl>
      )}
      {seeMoney && r.signedFormKey && (
        <p className="flex flex-wrap gap-3"><span className="font-semibold">Signed refund form{r.formSubmittedAt ? ` (${dateTime(r.formSubmittedAt)})` : ""}:</span>
          <a className="text-brand underline" href={`/api/files/refund-signed/${r.id}?inline=1`} target="_blank" rel="noopener">Preview</a>
          <a className="text-brand underline" href={`/api/files/refund-signed/${r.id}`}>Download</a></p>
      )}
      {seeMoney && (r.supportingDocs ?? []).length > 0 && <ul className="list-disc pl-5">{r.supportingDocs!.map((d, i) => <li key={i}>{d.name} · <a className="text-brand underline" href={`/api/files/refund-doc/${r.id}?i=${i}&inline=1`} target="_blank" rel="noopener">Preview</a> · <a className="text-brand underline" href={`/api/files/refund-doc/${r.id}?i=${i}`}>Download</a></li>)}</ul>}
      {r.receiptNumber && seeMoney && <a className="font-semibold text-brand underline" href={`/forms/refund-receipt/${r.id}`}>Refund confirmation {r.receiptNumber} (PDF)</a>}
    </div>
  );
}

const Hidden = ({ id }: { id: string }) => <input type="hidden" name="refundId" value={id} />;

/** The Finance/Admin action for the request's current step. */
export function RefundStaffActions({ r }: { r: StaffRefund }) {
  const c = r.currency ?? "USD";
  if (r.state === "PENDING_INITIAL_REVIEW") return (
    <div className="mt-3 grid gap-3 lg:grid-cols-2">
      <ActionForm action={refundInitialDecision} submit="Accept refund request" className="grid gap-2" buttonClass="btn-primary btn-sm justify-self-start">
        <Hidden id={r.id} /><input type="hidden" name="decision" value="accept" />
        <p className="text-xs muted">Accepting permanently closes the rest of this application (its history is kept) and asks the client for the signed refund form. It isn&apos;t a payment.</p>
        <label className="sr-only" htmlFor={`ia-${r.id}`}>Note</label><textarea id={`ia-${r.id}`} name="note" rows={2} className="input text-sm" placeholder="Note (optional)" />
      </ActionForm>
      <ActionForm action={refundInitialDecision} submit="Reject refund request" className="grid gap-2" buttonClass="btn-ghost btn-sm justify-self-start">
        <Hidden id={r.id} /><input type="hidden" name="decision" value="reject" />
        <p className="text-xs muted">The application goes back to {r.holdStage ? "the stage it was at" : "where it was"} and processing continues.</p>
        <label className="sr-only" htmlFor={`ir-${r.id}`}>Reason</label><textarea id={`ir-${r.id}`} name="note" rows={2} className="input text-sm" placeholder="Reason (shown to the client and consultant)" />
      </ActionForm>
    </div>
  );
  if (r.state === "FORM_SUBMITTED") return <ActionForm action={startFinalReview} submit="Start final review" className="mt-3 grid" buttonClass="btn-primary btn-sm justify-self-start"><Hidden id={r.id} /></ActionForm>;
  if (r.state === "UNDER_FINAL_REVIEW") return (
    <div className="mt-3 grid gap-3">
      <ActionForm action={refundFinalDecision} submit="Approve for payment" className="grid gap-3 rounded-xl border border-line p-3" buttonClass="btn-primary btn-sm justify-self-start">
        <Hidden id={r.id} /><input type="hidden" name="decision" value="approve" />
        <p className="text-sm">Total of approved payments: <strong>{money(r.amountPaid, c)}</strong> (recalculated when you approve). Add each deduction with its reason; the final amount is what remains.</p>
        <fieldset className="grid gap-2"><legend className="label">Deductions ({c})</legend>
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="grid gap-2 sm:grid-cols-[1fr_10rem]"><input name={`dReason${i}`} aria-label={`Deduction ${i + 1} reason`} className="input text-sm" placeholder={i ? "" : "Reason, e.g. visa fees already paid"} maxLength={300} /><input name={`dAmount${i}`} aria-label={`Deduction ${i + 1} amount`} inputMode="decimal" className="input text-sm" placeholder="Amount" /></div>)}
        </fieldset>
        <fieldset className="grid gap-2"><legend className="label">Payment schedule (must add up to the final amount)</legend>
          {[0, 1, 2].map((i) => <div key={i} className="grid gap-2 sm:grid-cols-2"><input name={`pAmount${i}`} aria-label={`Payment ${i + 1} amount`} inputMode="decimal" className="input text-sm" placeholder={`Payment ${i + 1} amount`} /><input name={`pDate${i}`} type="date" aria-label={`Payment ${i + 1} date`} className="input text-sm" /></div>)}
        </fieldset>
        <label className="sr-only" htmlFor={`fn-${r.id}`}>Note</label><textarea id={`fn-${r.id}`} name="note" rows={2} className="input text-sm" placeholder="Note (optional)" />
      </ActionForm>
      <div className="grid gap-3 lg:grid-cols-2">
        {(["correction", "reject"] as const).map((d) => (
          <ActionForm key={d} action={refundFinalDecision} submit={d === "correction" ? "Request corrections" : "Reject refund"} className="grid gap-2" buttonClass="btn-ghost btn-sm justify-self-start">
            <Hidden id={r.id} /><input type="hidden" name="decision" value={d} />
            <label className="sr-only" htmlFor={`f${d}-${r.id}`}>{d === "correction" ? "What to correct" : "Reason"}</label>
            <textarea id={`f${d}-${r.id}`} name="note" rows={2} className="input text-sm" placeholder={d === "correction" ? "What the client must correct" : "Reason (shown to the client)"} />
          </ActionForm>
        ))}
      </div>
    </div>
  );
  if (r.state === "APPROVED_FOR_PAYMENT") return <ActionForm action={startRefundPayment} submit="Start processing the payment" className="mt-3 grid" buttonClass="btn-primary btn-sm justify-self-start"><Hidden id={r.id} /></ActionForm>;
  if (r.state === "PROCESSING") {
    const parts = r.paymentSchedule ?? [];
    return (
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {parts.map((p, i) => p.paidAt ? null : (
          <ActionForm key={i} action={recordRefundPayout} submit={`Record payment ${i + 1} as paid`} className="grid gap-2 rounded-xl border border-line p-3 sm:grid-cols-2" buttonClass="btn-primary btn-sm justify-self-start">
            <Hidden id={r.id} /><input type="hidden" name="part" value={i} />
            <p className="text-sm font-semibold sm:col-span-2">Payment {i + 1}: {money(p.amount, c)} (planned {p.dueDate})</p>
            <div><label className="label" htmlFor={`pm-${r.id}-${i}`}>Paid by</label><select id={`pm-${r.id}-${i}`} name="method" className="input" defaultValue={r.payoutMethod ?? "MOBILE_MONEY"}><option value="MOBILE_MONEY">Mobile money</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CASH">Cash</option></select></div>
            <div><label className="label" htmlFor={`pd-${r.id}-${i}`}>Date paid</label><input id={`pd-${r.id}-${i}`} name="paidAt" type="date" className="input" required /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor={`pr-${r.id}-${i}`}>Transfer reference</label><input id={`pr-${r.id}-${i}`} name="reference" className="input" required maxLength={80} /></div>
          </ActionForm>
        ))}
      </div>
    );
  }
  return null;
}

export const refundSummary = (r: { state: string; finalAmount: string | null; currency: string | null; paidAt: Date | null }) =>
  r.state === "COMPLETED" && r.finalAmount ? `Refunded ${money(r.finalAmount, r.currency ?? "USD")} on ${date(r.paidAt)}` : null;

// The client's next step on a refund request: wait for the initial review, then fill in and upload the signed
// refund form, then see the approved amount with each deduction and the payment dates, and finally the refund
// confirmation. Acceptance is never shown as money paid.
import { submitRefundForm } from "@/app/portal/request-actions";
import { money } from "@/lib/format";
import { ActionForm } from "./action-form";

type R = { id: string; kind: string; state: string; currency: string | null; amountPaid: string | null; deductions: { reason: string; amount: string }[] | null; totalDeductions: string | null; finalAmount: string | null; paymentSchedule: { amount: string; dueDate: string; paidAt?: string; reference?: string }[] | null; formReviewNote: string | null; initialDecisionNote: string | null; receiptNumber: string | null; signedFormKey: string | null };

export function RefundClientStep({ r }: { r: R }) {
  if (r.kind !== "REFUND") return null;
  const c = r.currency ?? "USD";
  if (r.state === "PENDING_INITIAL_REVIEW") return <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="refund-step">Your request is pending initial review by FIRST FLIGHT. Processing of your application is temporarily suspended until then. Total of your approved payments: <strong>{money(r.amountPaid, c)}</strong>.</p>;
  if (r.state === "AWAITING_FORM" || r.state === "CORRECTION_REQUIRED") return (
    <div className="mt-3 rounded-xl border-2 border-gold bg-gold/10 p-4" data-testid="refund-step">
      <p className="font-semibold">{r.state === "CORRECTION_REQUIRED" ? "Please correct your refund form" : "Your refund request was accepted: complete the refund form"}</p>
      {r.state === "CORRECTION_REQUIRED" && r.formReviewNote && <p className="mt-1 text-sm"><span className="font-semibold">What to correct:</span> {r.formReviewNote}</p>}
      <p className="mt-1 text-sm">1. <a className="font-semibold text-brand underline" href={`/forms/refund-request/${r.id}`}>Download your refund form (PDF)</a>, fill it in and sign it. 2. Enter how you want to be paid. 3. Upload the signed form and any supporting documents. Acceptance is not a payment: the final amount is confirmed after FIRST FLIGHT reviews your form.</p>
      <ActionForm action={submitRefundForm} submit={r.state === "CORRECTION_REQUIRED" ? "Resubmit the refund form" : "Submit the signed refund form"} className="mt-3 grid gap-3 sm:grid-cols-2">
        <input type="hidden" name="refundId" value={r.id} />
        <div><label className="label" htmlFor={`rm-${r.id}`}>Refund by</label><select id={`rm-${r.id}`} name="method" className="input" defaultValue="MOBILE_MONEY"><option value="MOBILE_MONEY">Mobile money</option><option value="BANK_TRANSFER">Bank transfer</option></select></div>
        <div><label className="label" htmlFor={`ran-${r.id}`}>Name on the account</label><input id={`ran-${r.id}`} name="accountName" className="input" maxLength={120} required /></div>
        <div className="sm:col-span-2"><label className="label" htmlFor={`rad-${r.id}`}>Mobile money number, or bank and account number</label><input id={`rad-${r.id}`} name="accountDetails" className="input" maxLength={300} required /></div>
        <div><label className="label" htmlFor={`rsf-${r.id}`}>Signed refund form (PDF, JPG or PNG)</label><input id={`rsf-${r.id}`} name="signedForm" type="file" accept="application/pdf,image/jpeg,image/png" required className="input" /></div>
        <div><label className="label" htmlFor={`rsd-${r.id}`}>Supporting documents (optional, up to 5)</label><input id={`rsd-${r.id}`} name="supporting" type="file" multiple accept="application/pdf,image/jpeg,image/png" className="input" /></div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" name="declaration" className="mt-1 size-4 accent-brand" /> I signed this refund form and the account given is mine.</label>
      </ActionForm>
    </div>
  );
  if (r.state === "FORM_SUBMITTED" || r.state === "UNDER_FINAL_REVIEW") return <p className="mt-2 text-sm" data-testid="refund-step">Your signed refund form is {r.state === "FORM_SUBMITTED" ? "submitted" : "under final review"}. We&apos;ll tell you the confirmed amount and the payment dates.</p>;
  if (["APPROVED_FOR_PAYMENT", "PROCESSING", "COMPLETED"].includes(r.state)) return (
    <div className="mt-3 rounded-xl bg-mist p-3 text-sm" data-testid="refund-step">
      <dl className="grid gap-1">
        <div className="flex justify-between gap-3"><dt>Total of approved payments</dt><dd className="font-semibold">{money(r.amountPaid, c)}</dd></div>
        {(r.deductions ?? []).map((d, i) => <div key={i} className="flex justify-between gap-3"><dt>Deduction: {d.reason}</dt><dd>− {money(d.amount, c)}</dd></div>)}
        <div className="flex justify-between gap-3"><dt>Total deductions</dt><dd>− {money(r.totalDeductions ?? "0", c)}</dd></div>
        <div className="flex justify-between gap-3 border-t border-line pt-1"><dt className="font-semibold">{r.state === "COMPLETED" ? "Refunded" : "Refund approved for payment"}</dt><dd className="font-semibold" data-testid="refund-final">{money(r.finalAmount, c)}</dd></div>
      </dl>
      {(r.paymentSchedule ?? []).length > 0 && <ul className="mt-2">{r.paymentSchedule!.map((p, i) => <li key={i}>Payment {i + 1}: {money(p.amount, c)} · {p.paidAt ? `paid ${p.paidAt} (reference ${p.reference})` : `planned ${p.dueDate}`}</li>)}</ul>}
      {r.receiptNumber && <a className="mt-2 inline-block font-semibold text-brand underline" href={`/forms/refund-receipt/${r.id}`}>Download refund confirmation {r.receiptNumber} (PDF)</a>}
    </div>
  );
  if (r.state === "REJECTED") return (r.formReviewNote || r.initialDecisionNote) ? <p className="mt-2 rounded-lg bg-mist px-3 py-2 text-sm"><span className="font-semibold">Reason:</span> {r.formReviewNote ?? r.initialDecisionNote}</p> : null;
  return null;
}

// The refund / reapplication form: the client's online version, or the staff version for a signed paper form.
import { submitRefund } from "@/app/portal/request-actions";
import { recordPaperRefund } from "@/app/staff/(app)/finance/refund-actions";
import { ActionForm } from "./action-form";

type Inv = { id: string; number: string; description: string; currency: string; amount: string; status: string; payments: { amount: string }[] };

export function RefundForm({ applicationId, allowReapplication, refundOpen, mode, clientName, fixedKind }: { applicationId: string; invoices?: Inv[]; allowReapplication: boolean; refundOpen: boolean; mode: "client" | "paper"; clientName: string; fixedKind?: "REFUND" | "REAPPLICATION" }) {
  if (fixedKind) { refundOpen = fixedKind === "REFUND"; allowReapplication = fixedKind === "REAPPLICATION"; }
  const id = (k: string) => `${mode}-${k}-${applicationId}`;
  return (
    <ActionForm action={mode === "client" ? submitRefund : recordPaperRefund} submit={mode === "client" ? "Sign and submit" : "Record the paper form"} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="applicationId" value={applicationId} />
      {fixedKind ? <input type="hidden" name="kind" value={fixedKind} /> : <fieldset className="sm:col-span-2"><legend className="label">What are you asking for?</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {refundOpen && <label className="flex items-center gap-2"><input type="radio" name="kind" value="REFUND" defaultChecked /> A refund of money paid</label>}
          {allowReapplication && <label className="flex items-center gap-2"><input type="radio" name="kind" value="REAPPLICATION" defaultChecked={!refundOpen} /> Reapply instead of a refund (keep what was paid)</label>}
        </div>
      </fieldset>}
      <div className="sm:col-span-2"><label className="label" htmlFor={id("reason")}>Reason</label><textarea id={id("reason")} name="reason" rows={3} className="input" required maxLength={2000} /></div>
      {refundOpen && <p className="rounded-lg bg-white/70 p-3 text-xs sm:col-span-2" data-testid="refund-amount-note">For a refund you don&apos;t choose an amount: it&apos;s worked out from your approved payments (instalments not yet paid don&apos;t count). Asking for a refund <strong>suspends the processing of your application</strong> until Finance or an administrator decides. If it&apos;s accepted, you&apos;ll fill in and sign a refund form, and FIRST FLIGHT confirms the final amount, any deductions and the payment dates after reviewing it.</p>}
      {mode === "client" ? <>
        <div className="sm:col-span-2"><label className="label" htmlFor={id("sup")}>Supporting document (optional: PDF, JPG or PNG)</label><input id={id("sup")} name="supporting" type="file" accept="application/pdf,image/jpeg,image/png" className="input" /></div>
        <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" name="declaration" className="mt-1 size-4 accent-brand" /> I confirm this information is correct and any account given is mine.</label>
        <div className="sm:col-span-2"><label className="label" htmlFor={id("sig")}>Type your full name to sign</label><input id={id("sig")} name="declarationName" className="input" placeholder={clientName} required maxLength={120} /></div>
      </> : <>
        <div className="sm:col-span-2"><label className="label" htmlFor={id("form")}>Scan of the signed paper form (PDF, JPG or PNG)</label><input id={id("form")} name="form" type="file" accept="application/pdf,image/jpeg,image/png" required className="input" /></div>
        <div><label className="label" htmlFor={id("sig")}>Name the client signed with</label><input id={id("sig")} name="declarationName" className="input" defaultValue={clientName} maxLength={120} /></div>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" className="mt-1 size-4 accent-brand" /> The client filled in and signed this form.</label>
      </>}
    </ActionForm>
  );
}

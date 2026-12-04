// Staff-only controls for one application. Server component: it renders forms bound to server actions.
import { reviewDocument, requestDocument, updateProgress, postUpdate } from "@/app/staff/(app)/case-actions";
import { STAGES, STAGE_LABEL, label } from "@/lib/format";
import { ActionForm } from "./action-form";

export function ReviewControls({ applicationId, itemId, label }: { applicationId: string; itemId: string; label: string }) {
  return (
    <div className="mt-3 grid gap-2 rounded-xl border border-line bg-mist/60 p-3 sm:grid-cols-[auto_1fr]">
      <ActionForm action={reviewDocument} submit={`Verify ${label}`} pendingLabel="Verifying…" className="grid content-start gap-2" buttonClass="btn-primary btn-sm">
        <input type="hidden" name="applicationId" value={applicationId} /><input type="hidden" name="itemId" value={itemId} /><input type="hidden" name="decision" value="verify" />
      </ActionForm>
      <ActionForm action={reviewDocument} submit="Reject" pendingLabel="Rejecting…" className="flex flex-wrap items-start gap-2" buttonClass="btn-ghost btn-sm">
        <input type="hidden" name="applicationId" value={applicationId} /><input type="hidden" name="itemId" value={itemId} /><input type="hidden" name="decision" value="reject" />
        <label className="sr-only" htmlFor={`r-${itemId}`}>Reason for rejecting {label}</label>
        <input id={`r-${itemId}`} name="reason" className="input min-h-9 flex-1 py-1.5 text-sm" placeholder="Reason, shown to the client (e.g. photo is blurred)" maxLength={500} />
      </ActionForm>
    </div>
  );
}

export function RequestDocumentForm({ applicationId }: { applicationId: string }) {
  return (
    <ActionForm action={requestDocument} submit="Request from client" pendingLabel="Requesting…">
      <input type="hidden" name="applicationId" value={applicationId} />
      <div><label className="label" htmlFor="rq-label">Document needed</label><input id="rq-label" name="label" className="input" placeholder="e.g. Police clearance certificate" required maxLength={150} /></div>
      <div><label className="label" htmlFor="rq-note">Instructions for the client (optional)</label><input id="rq-note" name="note" className="input" placeholder="e.g. Issued in the last 6 months" maxLength={500} /></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="mandatory" defaultChecked className="size-4 accent-brand" /> Required</label>
    </ActionForm>
  );
}

const STOP_OPTIONS = [["NOT_ELIGIBLE", "Not eligible"], ["UNSUCCESSFUL", "Unsuccessful"], ["WITHDRAWN", "Withdrawn"]] as const;
const OPEN_STAGES = STAGES.filter((st) => st !== "COMPLETED");

/**
 * Changes the one current stage and status. Only the changes that fit the current state are offered; the server
 * checks the same rules (lib/app-status) whatever is submitted. fromStage/fromStatus let it refuse a stale form.
 */
export function ProgressForm({ applicationId, stage, status, visaFlow = false, admin = false, closedRefund = false }: { applicationId: string; stage: string; status: string; visaFlow?: boolean; admin?: boolean; closedRefund?: boolean }) {
  const base = <><input type="hidden" name="applicationId" value={applicationId} /><input type="hidden" name="fromStage" value={stage} /><input type="hidden" name="fromStatus" value={status} /></>;
  const now = <p className="text-sm" data-testid="progress-current">Current: <strong>{label(status)}</strong>{status !== "COMPLETED" && <> at <strong>{STAGE_LABEL[stage]}</strong></>}</p>;
  if (closedRefund) return <div className="grid gap-2">{now}<p className="text-sm muted">A refund was accepted: the rest of this process is permanently closed.</p></div>;
  const msg = (lbl: string, required = false) => <div><label className="label" htmlFor={`pg-msg-${applicationId}`}>{lbl}</label><textarea id={`pg-msg-${applicationId}`} name="message" rows={3} className="input" required={required} maxLength={2000} /></div>;
  const why = (lbl: string) => <div><label className="label" htmlFor={`pg-why-${applicationId}`}>{lbl}</label><input id={`pg-why-${applicationId}`} name="reason" className="input" required minLength={5} maxLength={500} /></div>;

  if (status === "COMPLETED") return (
    <div className="grid gap-3" data-testid="progress-completed">
      {now}
      {admin ? (
        <details className="rounded-xl bg-mist p-3"><summary className="cursor-pointer text-sm font-semibold text-brand">Reopen or correct this completed application (administrator)</summary>
          <ActionForm action={updateProgress} submit="Save correction" resetOnSuccess={false} className="mt-3 grid gap-3" buttonClass="btn-ghost btn-sm justify-self-start">
            {base}
            <p className="text-sm muted">Only for a mistake or a genuine reopening. The completion is kept in the history.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="label" htmlFor={`pg-st-${applicationId}`}>New status</label><select id={`pg-st-${applicationId}`} name="status" className="input" defaultValue="ACTIVE"><option value="ACTIVE">Reopen (active)</option>{STOP_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              <div><label className="label" htmlFor={`pg-sg-${applicationId}`}>Stage</label><select id={`pg-sg-${applicationId}`} name="stage" className="input" defaultValue="FINAL_COLLECTION">{OPEN_STAGES.map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}</select></div>
            </div>
            {why("Reason (kept in the history)")}
            {msg("Message to the client (optional)")}
          </ActionForm>
        </details>
      ) : <p className="text-sm muted">Completed applications stay completed. Only an administrator can reopen or correct one.</p>}
    </div>
  );

  if (status === "NOT_ELIGIBLE" || status === "UNSUCCESSFUL" || status === "WITHDRAWN") return (
    <div className="grid gap-3" data-testid="progress-stopped">
      {now}
      <ActionForm action={updateProgress} submit={`Resume at ${STAGE_LABEL[stage]}`} resetOnSuccess={false} className="grid gap-3" buttonClass="btn-primary btn-sm justify-self-start">
        {base}<input type="hidden" name="status" value="ACTIVE" /><input type="hidden" name="stage" value={stage} />
        <p className="text-sm muted">Resuming makes the application active again at {STAGE_LABEL[stage]}, where it stopped.</p>
        {msg("Message to the client (optional)")}
      </ActionForm>
      {admin && (
        <details className="rounded-xl bg-mist p-3"><summary className="cursor-pointer text-sm font-semibold text-brand">Correct the closing reason (administrator)</summary>
          <ActionForm action={updateProgress} submit="Save correction" resetOnSuccess={false} className="mt-3 grid gap-3" buttonClass="btn-ghost btn-sm justify-self-start">
            {base}<input type="hidden" name="stage" value={stage} />
            <div><label className="label" htmlFor={`pg-cs-${applicationId}`}>Closed as</label><select id={`pg-cs-${applicationId}`} name="status" className="input" defaultValue={STOP_OPTIONS.find(([v]) => v !== status)![0]}>{STOP_OPTIONS.filter(([v]) => v !== status && !(visaFlow && v === "UNSUCCESSFUL")).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            {why("Reason (kept in the history)")}
          </ActionForm>
        </details>
      )}
    </div>
  );

  // Visa workflow: stages move in the Visa processing panel; here the consultant can only close the application.
  if (visaFlow) return (
    <ActionForm action={updateProgress} submit="Close the application" resetOnSuccess={false} buttonClass="btn-ghost btn-sm justify-self-start">
      {now}
      <p className="text-sm muted">This visa application moves through the six visa stages in the Visa processing panel. Close it here only if the client is not eligible or withdraws.</p>
      {base}<input type="hidden" name="stage" value={stage} />
      <div><label className="label" htmlFor="pg-status">Close as</label><select id="pg-status" name="status" className="input" defaultValue="NOT_ELIGIBLE"><option value="NOT_ELIGIBLE">Not eligible</option><option value="WITHDRAWN">Withdrawn</option></select></div>
      {msg("Message to the client", true)}
    </ActionForm>
  );

  return (
    <ActionForm action={updateProgress} submit="Save progress" resetOnSuccess={false}>
      {now}
      {base}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="pg-stage">Stage</label><select id="pg-stage" name="stage" className="input" defaultValue={stage}>{OPEN_STAGES.map((st) => <option key={st} value={st}>{STAGE_LABEL[st]}</option>)}</select></div>
        <div><label className="label" htmlFor="pg-status">Status</label><select id="pg-status" name="status" className="input" defaultValue={status}>
          <option value="ACTIVE">Active</option><option value="COMPLETED">Completed</option>{STOP_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      </div>
      <p className="text-xs muted">Completing moves the application to the Completed stage. Closing it as not eligible, unsuccessful or withdrawn keeps it at its current stage, so it can be resumed there.</p>
      {msg("Message to the client (needed when closing as not eligible, unsuccessful or withdrawn)")}
    </ActionForm>
  );
}

export function UpdateForm({ applicationId }: { applicationId: string }) {
  return (
    <ActionForm action={postUpdate} submit="Post" pendingLabel="Posting…">
      <input type="hidden" name="applicationId" value={applicationId} />
      <div><label className="label" htmlFor="up-body">Message</label><textarea id="up-body" name="body" rows={3} className="input" required maxLength={4000} /></div>
      <fieldset className="flex flex-wrap gap-4 text-sm"><legend className="sr-only">Who can see this</legend>
        <label className="flex items-center gap-2"><input type="radio" name="visibility" value="CLIENT" defaultChecked className="accent-brand" /> Update for the client</label>
        <label className="flex items-center gap-2"><input type="radio" name="visibility" value="INTERNAL" className="accent-brand" /> Internal note (staff only)</label>
      </fieldset>
    </ActionForm>
  );
}

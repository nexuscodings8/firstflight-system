// The visa processing workflow on an application: where it stands in the six stages, the visa form, the
// appointment and biometrics, the embassy submission and the decision. Clients fill the form; the assigned
// consultant (or an administrator) records each step; Finance and other staff read it.
import { issueVisaForm, recordEmbassySubmission, recordVisaDecision, reviewVisaForm, scheduleVisaAppointment, submitVisaForm, updateVisaStep, uploadVisaDocument } from "@/app/visa-actions";
import type { FullApplication } from "@/lib/applications";
import { dateTime } from "@/lib/format";
import { DOC_STATE_VISA, REQUIREMENT_TEXT, VISA_STAGE_LABEL, canSkip, documentsValid, visaIdx } from "@/lib/visa-flow";
import { ActionForm } from "./action-form";

const fmt = (d: Date) => d.toLocaleString("en-GB", { timeZone: "Africa/Kigali", dateStyle: "medium", timeStyle: "short" });
const kigaliToday = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const STEP_TEXT: Record<string, string> = { PENDING: "To arrange", SCHEDULED: "Scheduled", COMPLETED: "Completed", NOT_REQUIRED: "Not required" };

export function VisaFlowPanel({ app, mode, canWork = false, role, notices, blockedReason }: {
  app: FullApplication; mode: "client" | "staff"; canWork?: boolean; role?: string; notices?: React.ReactNode;
  /** Why the application is still waiting at Visa form completed (payment), worked out on the server. */ blockedReason?: string | null;
}) {
  const vc = app.visaCase, form = app.visaForm, st = app.visaStage;
  if (!vc || !st) return null;
  const at = visaIdx(st), active = app.status === "ACTIVE";
  const work = mode === "staff" && canWork && active;
  const items = app.checklist;
  const count = (k: string) => items.filter((c) => c.state === k).length;
  const missing = items.filter((c) => ["PENDING", "REQUESTED"].includes(c.state)).length;
  const valid = documentsValid(items);
  const files = (kind: string) => app.caseFiles.filter((f) => f.kind === kind);
  const fileLink = (f: FullApplication["caseFiles"][number]) => <li key={f.id}><a className="text-brand underline" href={`/${mode === "client" ? "portal" : "staff"}/viewer/case/${f.id}`}>{f.title}</a> <span className="muted">· {f.fileName} · {dateTime(f.createdAt)}</span></li>;
  const box = (n: number, title: string, children: React.ReactNode, id?: string) => (
    <div id={id} className={`rounded-xl border p-4 ${n === at && active ? "border-brand bg-mist/60" : "border-line bg-white"}`} data-testid={`visa-step-${n + 1}`}>
      <h3 className="text-base"><span className="mr-2 inline-grid size-6 place-items-center rounded-full bg-brand text-xs text-white">{n + 1}</span>{title}{n < at || (n === at && !active && vc.decisionAt) ? <span className="badge ml-2 bg-emerald-50 text-emerald-700">Done</span> : n === at && active ? <span className="badge ml-2 bg-blue-50 text-brand">Current</span> : null}</h3>
      <div className="mt-2 grid gap-2 text-sm">{children}</div>
    </div>
  );
  return (
    <section id="visa-flow" className="card p-6" aria-labelledby="vf-h" data-testid="visa-flow">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="vf-h" className="text-xl">Visa processing</h2>
        <p className="text-sm"><strong>{vc.categoryName}</strong> · {vc.destinationName} · stage <strong data-testid="visa-stage">{VISA_STAGE_LABEL[st as keyof typeof VISA_STAGE_LABEL]}</strong></p>
      </div>
      {notices}
      <p className="mt-1 text-xs muted">Appointment: {REQUIREMENT_TEXT[vc.appointmentRequirement]} · Biometrics: {REQUIREMENT_TEXT[vc.biometricsRequirement]}{vc.processingNotes ? ` · ${vc.processingNotes}` : ""}</p>
      <div className="mt-4 grid gap-3">
        {box(0, VISA_STAGE_LABEL.REQUEST, <p>Requested {dateTime(app.createdAt)}. {app.consultant ? <>Consultant: <strong>{app.consultant.name}</strong>.</> : "Waiting for a consultant to be assigned."}</p>)}

        {box(1, VISA_STAGE_LABEL.DOCUMENTS, <>
          <p data-testid="visa-doc-summary">Valid: <strong>{count("VERIFIED")}</strong> · Invalid: <strong>{count("REJECTED")}</strong> · Missing: <strong>{missing}</strong> · To check: <strong>{count("UPLOADED")}</strong></p>
          {items.some((c) => c.state === "REJECTED" || ["PENDING", "REQUESTED"].includes(c.state)) && (
            <ul className="list-disc pl-5">{items.filter((c) => c.state === "REJECTED" || ["PENDING", "REQUESTED"].includes(c.state)).map((c) => <li key={c.id}>{c.label}: <strong>{DOC_STATE_VISA[c.state]}</strong>{c.note ? ` (${c.note})` : ""}</li>)}</ul>)}
          <p className="muted">{form ? `All required documents were confirmed valid; the visa form was sent on ${fmt(form.issuedAt)}.` : valid && items.length ? "All required documents are valid." : mode === "client" ? "Upload each required document in the checklist above. The visa form is sent to you as soon as your consultant has confirmed every one is valid." : "Mark each document valid or invalid in the checklist above, or request missing ones. The visa form goes out automatically once every required document is valid."}</p>
          {work && !form && at === 1 && valid && <ActionForm action={issueVisaForm} submit="Send the visa form" buttonClass="btn-ghost btn-sm justify-self-start"><input type="hidden" name="applicationId" value={app.id} /></ActionForm>}
        </>)}

        {box(2, VISA_STAGE_LABEL.FORM_COMPLETED, <>
          <div id="visa-form" />
          {!form ? <p className="muted">{mode === "client" ? "Your visa application form will appear here once your documents are validated." : "Not sent yet: it's issued only after document validation."}</p> : (
            <>
              <p><strong>{form.title}</strong> · sent {fmt(form.issuedAt)}{form.submittedAt ? ` · submitted ${fmt(form.submittedAt)}` : ""} · <span className="font-semibold" data-testid="visa-form-status">{form.status === "ISSUED" ? "Waiting for the client" : form.status === "CORRECTION" ? "Correction requested" : form.reviewedAt ? `Submitted, reviewed by ${form.reviewedBy?.name ?? "staff"}` : "Submitted"}</span></p>
              {form.instructions && <p className="whitespace-pre-line rounded-lg bg-white p-2">{form.instructions}</p>}
              {form.templateKey && <p><a className="font-semibold text-brand underline" href={`/api/files/visa-template/${form.id}`}>Download the official form ({form.templateName})</a></p>}
              {form.status === "CORRECTION" && form.correctionNote && <p className="rounded-lg bg-amber-50 p-2 text-amber-900" data-testid="visa-form-correction">To correct: {form.correctionNote}</p>}
              {mode === "client" && active && form.status !== "SUBMITTED" ? (
                <ActionForm action={submitVisaForm} submit={form.status === "CORRECTION" ? "Submit the corrected form" : "Submit the visa form"} className="grid gap-3 rounded-xl bg-white p-3 sm:grid-cols-2" resetOnSuccess={false}>
                  <input type="hidden" name="applicationId" value={app.id} />
                  {form.fields.map((f) => {
                    const id = `vf-${f.key}`, v = form.answers[f.key] ?? "", wide = f.type === "textarea" || f.type === "file";
                    const lab = <label className="label" htmlFor={id}>{f.label}{f.required ? " *" : " (optional)"}</label>;
                    return (
                      <div key={f.key} className={wide ? "sm:col-span-2" : ""}>{lab}
                        {f.type === "textarea" ? <textarea id={id} name={`a_${f.key}`} defaultValue={v} rows={3} className="input" required={f.required} maxLength={4000} />
                          : f.type === "select" ? <select id={id} name={`a_${f.key}`} defaultValue={v} className="input" required={f.required}><option value="">Choose…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</select>
                          : f.type === "yesno" ? <select id={id} name={`a_${f.key}`} defaultValue={v} className="input" required={f.required}><option value="">Choose…</option><option>Yes</option><option>No</option></select>
                          : f.type === "file" ? <><input id={id} name={`file_${f.key}`} type="file" accept="application/pdf,image/jpeg,image/png" className="input" required={f.required && !form.files[f.key]} />{form.files[f.key] && <span className="text-xs muted">Already attached: {form.files[f.key].name} (attach a new file to replace it)</span>}</>
                          : <input id={id} name={`a_${f.key}`} type={f.type === "date" ? "date" : "text"} defaultValue={v} className="input" required={f.required} maxLength={300} />}
                        {f.help && <span className="text-xs muted">{f.help}</span>}
                      </div>
                    );
                  })}
                  <p className="text-xs muted sm:col-span-2">Check every answer: once submitted, Finance prepares your invoice.</p>
                </ActionForm>
              ) : form.status !== "ISSUED" ? (
                <dl className="grid gap-x-4 gap-y-1 rounded-xl bg-white p-3 sm:grid-cols-2" data-testid="visa-form-answers">
                  {form.fields.map((f) => <div key={f.key}><dt className="text-xs muted">{f.label}</dt><dd className="font-semibold">{f.type === "file" ? (form.files[f.key] ? <a className="text-brand underline" href={`/api/files/visa-form/${form.id}?f=${f.key}&inline=1`} target="_blank" rel="noopener">{form.files[f.key].name}</a> : "-") : form.answers[f.key] || "-"}</dd></div>)}
                </dl>
              ) : null}
              {work && form.status === "SUBMITTED" && (
                <div className="flex flex-wrap items-start gap-3">
                  {!form.reviewedAt && <ActionForm action={reviewVisaForm} submit="Mark the form reviewed" buttonClass="btn-ghost btn-sm"><input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="decision" value="ok" /></ActionForm>}
                  <details className="flex-1"><summary className="cursor-pointer font-semibold text-brand">Ask the client to correct the form</summary>
                    <ActionForm action={reviewVisaForm} submit="Send back for correction" className="mt-2 grid gap-2" buttonClass="btn-ghost btn-sm justify-self-start">
                      <input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="decision" value="correct" />
                      <label className="label" htmlFor="vf-corr">What needs correcting</label><textarea id="vf-corr" name="note" rows={2} className="input" required maxLength={1000} />
                    </ActionForm></details>
                </div>)}
              {at === 2 && <p className="rounded-lg bg-amber-50 p-2 text-amber-900" data-testid="visa-payment-wait">{mode === "client" ? "Finance prepares your invoice. Your application moves to Appointment and biometrics as soon as the required payment is approved." : blockedReason ?? "Waiting for Finance."}</p>}
            </>
          )}
        </>)}

        {box(3, VISA_STAGE_LABEL.APPOINTMENT, <>
          <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2">
            <div><dt className="text-xs muted">Appointment</dt><dd className="font-semibold" data-testid="visa-appointment-status">{STEP_TEXT[vc.appointmentStatus]}{vc.appointmentAt ? `: ${fmt(vc.appointmentAt)}` : ""}</dd></div>
            <div><dt className="text-xs muted">Biometrics</dt><dd className="font-semibold" data-testid="visa-biometrics-status">{STEP_TEXT[vc.biometricsStatus]}</dd></div>
            {vc.appointmentLocation && <div className="sm:col-span-2"><dt className="text-xs muted">Where</dt><dd className="font-semibold">{vc.appointmentLocation}</dd></div>}
            {vc.appointmentInstructions && <div className="sm:col-span-2"><dt className="text-xs muted">Instructions</dt><dd className="whitespace-pre-line">{vc.appointmentInstructions}</dd></div>}
            {vc.notRequiredReason && <div className="sm:col-span-2"><dt className="text-xs muted">Not required because</dt><dd>{vc.notRequiredReason}</dd></div>}
          </dl>
          {work && st === "APPOINTMENT" && (
            <div className="grid gap-3">
              {vc.appointmentStatus !== "NOT_REQUIRED" && (vc.appointmentStatus !== "COMPLETED") && (
                <details open={vc.appointmentStatus === "PENDING"}><summary className="cursor-pointer font-semibold text-brand">{vc.appointmentStatus === "SCHEDULED" ? "Change the appointment" : "Schedule the appointment"}</summary>
                  <ActionForm action={scheduleVisaAppointment} submit="Save and notify the client" className="mt-2 grid gap-2 sm:grid-cols-2" resetOnSuccess={false}>
                    <input type="hidden" name="applicationId" value={app.id} />
                    <div><label className="label" htmlFor="va-d">Date</label><input id="va-d" name="date" type="date" className="input" required defaultValue={vc.appointmentAt ? new Date(+vc.appointmentAt + 2 * 3_600_000).toISOString().slice(0, 10) : ""} /></div>
                    <div><label className="label" htmlFor="va-t">Time (Kigali)</label><input id="va-t" name="time" type="time" className="input" required defaultValue={vc.appointmentAt ? new Date(+vc.appointmentAt + 2 * 3_600_000).toISOString().slice(11, 16) : ""} /></div>
                    <div className="sm:col-span-2"><label className="label" htmlFor="va-l">Location</label><input id="va-l" name="location" className="input" required maxLength={300} defaultValue={vc.appointmentLocation ?? ""} /></div>
                    <div className="sm:col-span-2"><label className="label" htmlFor="va-i">Instructions for the client</label><textarea id="va-i" name="instructions" rows={2} className="input" maxLength={2000} defaultValue={vc.appointmentInstructions ?? ""} /></div>
                  </ActionForm></details>)}
              <div className="flex flex-wrap gap-2">
                {vc.appointmentStatus === "SCHEDULED" && <ActionForm action={updateVisaStep} submit="Mark the appointment completed" buttonClass="btn-ghost btn-sm"><input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="part" value="appointment" /><input type="hidden" name="action" value="complete" /></ActionForm>}
                {vc.biometricsStatus === "PENDING" && <ActionForm action={updateVisaStep} submit="Mark the biometrics completed" buttonClass="btn-ghost btn-sm"><input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="part" value="biometrics" /><input type="hidden" name="action" value="complete" /></ActionForm>}
              </div>
              {(["appointment", "biometrics"] as const).filter((p) => (p === "appointment" ? vc.appointmentStatus !== "COMPLETED" && vc.appointmentStatus !== "NOT_REQUIRED" : vc.biometricsStatus === "PENDING") && canSkip(p === "appointment" ? vc.appointmentRequirement : vc.biometricsRequirement, role ?? "")).map((p) => (
                <details key={p}><summary className="cursor-pointer text-sm font-semibold text-brand">Mark the {p} not required</summary>
                  <ActionForm action={updateVisaStep} submit={`Mark the ${p} not required`} className="mt-2 grid gap-2" buttonClass="btn-ghost btn-sm justify-self-start">
                    <input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="part" value={p} /><input type="hidden" name="action" value="not_required" />
                    <label className="label" htmlFor={`nr-${p}`}>Reason</label><input id={`nr-${p}`} name="reason" className="input" required maxLength={500} />
                  </ActionForm></details>))}
            </div>)}
        </>)}

        {box(4, VISA_STAGE_LABEL.EMBASSY, <>
          {vc.embassySubmittedAt ? (
            <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-2" data-testid="visa-embassy">
              <div><dt className="text-xs muted">Submitted</dt><dd className="font-semibold">{vc.embassySubmittedAt.toLocaleDateString("en-GB", { timeZone: "Africa/Kigali" })}</dd></div>
              <div><dt className="text-xs muted">Embassy or visa centre</dt><dd className="font-semibold">{vc.embassyName}</dd></div>
              {vc.embassyReference && <div><dt className="text-xs muted">Reference</dt><dd className="font-semibold">{vc.embassyReference}</dd></div>}
              {vc.embassyNote && <div className="sm:col-span-2"><dt className="text-xs muted">Details</dt><dd className="whitespace-pre-line">{vc.embassyNote}</dd></div>}
            </dl>) : <p className="muted">Not submitted yet.</p>}
          {files("VISA_SUBMISSION").length > 0 && <ul className="grid gap-1">{files("VISA_SUBMISSION").map(fileLink)}</ul>}
          {work && st === "APPOINTMENT" && (
            <details><summary className="cursor-pointer font-semibold text-brand">Record the embassy submission</summary>
              <ActionForm action={recordEmbassySubmission} submit="Record the submission" className="mt-2 grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="applicationId" value={app.id} />
                <div><label className="label" htmlFor="ve-d2">Date submitted</label><input id="ve-d2" name="date" type="date" className="input" required max={kigaliToday()} defaultValue={kigaliToday()} /></div>
                <div><label className="label" htmlFor="ve-e">Embassy or visa centre</label><input id="ve-e" name="embassy" className="input" required maxLength={200} /></div>
                <div><label className="label" htmlFor="ve-r">Submission reference (optional)</label><input id="ve-r" name="reference" className="input" maxLength={120} /></div>
                <div><label className="label" htmlFor="ve-f">Receipt (optional)</label><input id="ve-f" name="receipt" type="file" accept="application/pdf,image/jpeg,image/png" className="input" /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="ve-n2">Details for the client (optional)</label><textarea id="ve-n2" name="note" rows={2} className="input" maxLength={2000} /></div>
              </ActionForm></details>)}
          {work && at >= 4 && (
            <details><summary className="cursor-pointer text-sm font-semibold text-brand">Upload a submission document</summary>
              <ActionForm action={uploadVisaDocument} submit="Upload" className="mt-2 grid gap-2 sm:grid-cols-2" buttonClass="btn-ghost btn-sm justify-self-start">
                <input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="kind" value="VISA_SUBMISSION" />
                <div><label className="label" htmlFor="vu-t">Title</label><input id="vu-t" name="title" className="input" maxLength={120} placeholder="e.g. Courier receipt" /></div>
                <div><label className="label" htmlFor="vu-f">File</label><input id="vu-f" name="file" type="file" accept="application/pdf,image/jpeg,image/png" className="input" required /></div>
              </ActionForm></details>)}
        </>)}

        {box(5, VISA_STAGE_LABEL.DECISION, <>
          {vc.decisionAt ? (
            <p data-testid="visa-decision" className={`rounded-lg p-2 font-semibold ${vc.decisionResult === "APPROVED" ? "bg-emerald-50 text-emerald-800" : vc.decisionResult === "REJECTED" ? "bg-red-50 text-red-800" : "bg-slate-100"}`}>Decision: {vc.decisionOutcome} · {vc.decisionAt.toLocaleDateString("en-GB", { timeZone: "Africa/Kigali" })}{vc.decisionNote ? <span className="block font-normal">{vc.decisionNote}</span> : null}</p>
          ) : <p className="muted">No decision yet.</p>}
          {files("VISA_DECISION").length > 0 && <ul className="grid gap-1">{files("VISA_DECISION").map(fileLink)}</ul>}
          {work && (st === "EMBASSY" || (st === "DECISION" && vc.decisionResult === "OTHER")) && (
            <details open={st === "EMBASSY"}><summary className="cursor-pointer font-semibold text-brand">Record the visa decision</summary>
              <ActionForm action={recordVisaDecision} submit="Record the decision" className="mt-2 grid gap-2 sm:grid-cols-2">
                <input type="hidden" name="applicationId" value={app.id} />
                <div><label className="label" htmlFor="vd-o">Decision</label><select id="vd-o" name="outcome" className="input" required defaultValue=""><option value="" disabled>Choose…</option>{vc.outcomes.map((o) => <option key={o.label}>{o.label}</option>)}</select></div>
                <div><label className="label" htmlFor="vd-d">Decision date</label><input id="vd-d" name="date" type="date" className="input" required max={kigaliToday()} defaultValue={kigaliToday()} /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="vd-n">Message to the client (needed unless approved)</label><textarea id="vd-n" name="note" rows={2} className="input" maxLength={2000} /></div>
                <div className="sm:col-span-2"><label className="label" htmlFor="vd-f">Official decision document (optional)</label><input id="vd-f" name="file" type="file" accept="application/pdf,image/jpeg,image/png" className="input" /></div>
              </ActionForm></details>)}
          {work && at >= 5 && (
            <details><summary className="cursor-pointer text-sm font-semibold text-brand">Upload the decision document</summary>
              <ActionForm action={uploadVisaDocument} submit="Upload" className="mt-2 grid gap-2 sm:grid-cols-2" buttonClass="btn-ghost btn-sm justify-self-start">
                <input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="kind" value="VISA_DECISION" />
                <div><label className="label" htmlFor="vdu-t">Title</label><input id="vdu-t" name="title" className="input" maxLength={120} placeholder="Official decision" /></div>
                <div><label className="label" htmlFor="vdu-f">File</label><input id="vdu-f" name="file" type="file" accept="application/pdf,image/jpeg,image/png" className="input" required /></div>
              </ActionForm></details>)}
        </>)}
      </div>
    </section>
  );
}

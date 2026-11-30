// "Consultant who served this client": credited with the commission when the service is completed.
// Staff can see it; an administrator can record or correct it (every change is audited).
import { setServedBy } from "@/app/staff/(app)/commissions/actions";

import { STATUS_LABEL, rwf } from "@/lib/commission-calc";
import { ActionForm } from "./action-form";

type App = { id: string; servedBy: { id: string; name: string; employeeNumber: string | null } | null; consultant: { name: string } | null };
type Commission = { reference: string; status: string; amount: string; currency: string } | null;

export function ServedByBox({ app, admin, consultants, commission }: { app: App; admin: boolean; consultants: { id: string; name: string; active: boolean }[]; commission: Commission }) {
  return (
    <section id="served-by" className="card p-6" aria-labelledby="sb-h" data-testid="served-by-box">
      <h2 id="sb-h" className="text-xl">Consultant who served this client</h2>
      <p className="mt-2 text-sm" data-testid="served-by-name">{app.servedBy ? <><strong>{app.servedBy.name}</strong> <span className="font-mono text-xs muted">{app.servedBy.employeeNumber}</span></> : <>Not recorded yet{app.consultant ? `: the assigned consultant (${app.consultant.name}) is credited when the service is completed` : ""}.</>}</p>
      {commission && <p className="mt-1 text-sm muted" data-testid="served-by-commission">Commission {commission.reference}: {rwf(commission.amount)} · {STATUS_LABEL[commission.status]}</p>}
      {admin && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-semibold text-brand">{app.servedBy ? "Correct" : "Record"} the consultant who served this client</summary>
          <ActionForm action={setServedBy} submit="Save consultant" className="mt-3 grid gap-3 sm:grid-cols-2">
            <input type="hidden" name="applicationId" value={app.id} />
            <div><label className="label" htmlFor="sb-k">Consultant Who Served This Client</label><select id="sb-k" name="servedById" className="input" required defaultValue={app.servedBy?.id ?? ""}><option value="" disabled>Choose…</option>{consultants.map((k) => <option key={k.id} value={k.id}>{k.name}{k.active ? "" : " (former consultant)"}</option>)}</select></div>
            <div><label className="label" htmlFor="sb-r">Reason for the change</label><input id="sb-r" name="reason" className="input" required maxLength={500} /></div>
          </ActionForm>
        </details>
      )}
    </section>
  );
}

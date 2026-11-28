// Service contract and amendments on one application: what's signed, how, and what to do next.
import Link from "next/link";
import { chooseContractSigning, uploadSignedContract } from "@/app/contract-actions";
import type { FullApplication } from "@/lib/applications";
import { paymentFacts } from "@/lib/stage-rules";
import type { FeePlan } from "@/lib/fees";
import { date, dateTime } from "@/lib/format";
import { ActionForm } from "./action-form";
import { AmendmentsSection } from "./amendments-section";

export function ContractPanel({ app, mode, canWork = false, role, seeMoney = mode === "client", notices }: { app: FullApplication; mode: "client" | "staff"; canWork?: boolean; role?: string; seeMoney?: boolean; notices?: React.ReactNode }) {
  const plan = app.feePlan as FeePlan | null;
  const { firstPaid } = paymentFacts(app.invoices, plan?.installments[0]?.invoiceId ?? null);
  const allSigned = app.contracts.filter((c) => c.kind === "CONTRACT");
  const signed = allSigned.filter((c) => !c.supersededAt); // the copy in force
  const previous = allSigned.filter((c) => c.supersededAt).sort((a, b) => +b.createdAt - +a.createdAt);
  const amendments = app.contracts.filter((c) => c.kind === "AMENDMENT");
  const mode2 = app.contractSignMode;
  const open = app.status === "ACTIVE";
  return (
    <section id="contract" className="card p-6" aria-labelledby="ct-h">
      <h2 id="ct-h" className="text-xl">Service contract</h2>
      {notices}
      {signed.length === 0 && (
        !firstPaid ? (
          <p className="mt-2 text-sm muted">{mode === "client" ? "Your contract unlocks as soon as Finance approves your first instalment." : "Locked until Finance approves the first instalment."}</p>
        ) : !open ? (
          <p className="mt-2 text-sm muted">This application is closed.</p>
        ) : mode === "client" ? (
          <div className="mt-3 rounded-xl border-2 border-gold bg-gold/10 p-4" data-testid="contract-choice">
            <p className="font-semibold">Your contract is ready to sign.</p>
            {mode2 === "OFFICE" ? (
              <>
                <p className="mt-1 text-sm" data-testid="sign-mode">You chose to <strong>sign at the FIRST FLIGHT office</strong>{app.contractSignModeAt ? ` on ${date(app.contractSignModeAt)}` : ""}. Your consultant has been told; once you&apos;ve signed, they upload the signed copy here and your contract counts as signed.</p>
                <ActionForm action={chooseContractSigning} submit="Sign online instead" className="mt-3 grid" buttonClass="btn-ghost btn-sm justify-self-start"><input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="mode" value="ONLINE" /></ActionForm>
              </>
            ) : (
              <>
                <p className="mt-1 text-sm">How do you want to sign it?{mode2 === "ONLINE" ? <span data-testid="sign-mode"> You chose to sign online.</span> : null}</p>
                <div className="mt-3 flex flex-wrap gap-3">
                  {mode2 === "ONLINE"
                    ? <Link href={`/portal/applications/${app.id}/contract`} className="btn-gold btn-sm">Read and sign the contract</Link>
                    : <ActionForm action={chooseContractSigning} submit="Sign Contract Online" className="grid" buttonClass="btn-gold btn-sm"><input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="mode" value="ONLINE" /></ActionForm>}
                  <ActionForm action={chooseContractSigning} submit="Visit Office to Sign Contract" className="grid" buttonClass="btn-ghost btn-sm"><input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="mode" value="OFFICE" /></ActionForm>
                </div>
              </>
            )}
          </div>
        ) : (
          <p className="mt-2 text-sm" data-testid="staff-sign-mode">{mode2 === "OFFICE" ? <><strong>The client chose to sign at the office</strong>{app.contractSignModeAt ? ` (${date(app.contractSignModeAt)})` : ""}. {canWork ? <>Upload the signed copy below or under <Link className="text-brand underline" href={`/staff/contracts?app=${app.id}`}>Manual contracts</Link>.</> : null}</> : mode2 === "ONLINE" ? "The client chose to sign online." : "The client hasn't chosen yet how to sign (online or at the office)."}</p>
        )
      )}
      {[...signed, ...amendments].length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {[...signed, ...amendments].map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div>
                <p className="font-semibold">{c.title}{c.version ? <span className="ml-2 text-xs muted">version {c.version}</span> : null}</p>
                <p className="text-sm muted" data-testid="contract-method">{c.method === "ONLINE" ? `Signed online by ${c.signedName} on ${dateTime(c.signedAt)}` : `Signed at the office on ${date(c.signedAt)} · uploaded by ${c.uploadedBy?.name ?? "staff"} on ${dateTime(c.createdAt)}`}</p>
                {c.description && <p className="text-sm">{c.description}</p>}
              </div>
              <div className="flex gap-2">
                <a className="btn-ghost btn-sm" href={`/api/files/contract/${c.id}?inline=1`} target="_blank" rel="noopener">View</a>
                <a className="btn-ghost btn-sm" href={`/api/files/contract/${c.id}`}>Download</a>
              </div>
            </li>
          ))}
        </ul>
      )}
      {mode === "staff" && canWork && open && firstPaid && signed.length === 0 && (
        <details className="mt-4 rounded-xl bg-mist p-4">
          <summary className="cursor-pointer font-semibold text-brand">Upload a contract signed at the office</summary>
          <ActionForm action={uploadSignedContract} submit="Upload signed contract" className="mt-3 grid gap-3">
            <input type="hidden" name="applicationId" value={app.id} />
            <label className="grid gap-1 text-sm"><span className="font-semibold">Title</span><input name="title" className="input" placeholder="Service contract (signed at the office)" maxLength={160} /></label>
            <label className="grid gap-1 text-sm"><span className="font-semibold">Description (optional)</span><input name="description" className="input" maxLength={1000} /></label>
            <label className="grid gap-1 text-sm"><span className="font-semibold">Date the client signed</span><input type="date" name="signedOn" required className="input" /></label>
            <label className="grid gap-1 text-sm"><span className="font-semibold">Scan of the signed contract (PDF, JPG or PNG)</span><input type="file" name="file" accept="application/pdf,image/jpeg,image/png" required className="input" /></label>
            <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" className="mt-1" /> I confirm the client signed this copy in person.</label>
          </ActionForm>
        </details>
      )}
      {previous.length > 0 && (
        <details className="mt-3 rounded-xl bg-mist p-3 text-sm" data-testid="contract-history">
          <summary className="cursor-pointer font-semibold text-brand">Previous versions ({previous.length})</summary>
          <ul className="mt-2 divide-y divide-line">{previous.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>{c.title} · uploaded {dateTime(c.createdAt)} by {c.uploadedBy?.name ?? "staff"} · replaced {dateTime(c.supersededAt!)}</span>
              <a className="text-brand underline" href={`/api/files/contract/${c.id}?inline=1`} target="_blank" rel="noopener">View</a>
            </li>))}</ul>
        </details>
      )}
      {mode === "staff" && canWork && signed[0]?.method === "UPLOADED" && <ReplaceContract appId={app.id} current={signed[0]} />}
      <AmendmentsSection app={app} mode={mode} canWork={canWork} role={role} seeMoney={seeMoney} />
    </section>
  );
}

/** Staff replace an uploaded contract with a corrected copy; the earlier one stays as a previous version. */
export function ReplaceContract({ appId, current }: { appId: string; current: { id: string; title: string } }) {
  return (
    <details className="mt-3 rounded-xl bg-mist p-4">
      <summary className="cursor-pointer font-semibold text-brand">Replace or update the uploaded contract</summary>
      <ActionForm action={uploadSignedContract} submit="Upload new copy" className="mt-3 grid gap-3">
        <input type="hidden" name="applicationId" value={appId} /><input type="hidden" name="replaceId" value={current.id} />
        <label className="grid gap-1 text-sm"><span className="font-semibold">Title</span><input name="title" className="input" defaultValue={current.title} maxLength={160} /></label>
        <label className="grid gap-1 text-sm"><span className="font-semibold">Why it replaces the current copy</span><input name="description" className="input" required maxLength={1000} /></label>
        <label className="grid gap-1 text-sm"><span className="font-semibold">Date the client signed</span><input type="date" name="signedOn" required className="input" /></label>
        <label className="grid gap-1 text-sm"><span className="font-semibold">Scan (PDF, JPG or PNG)</span><input type="file" name="file" accept="application/pdf,image/jpeg,image/png" required className="input" /></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" className="mt-1" /> I confirm the client signed this copy in person.</label>
      </ActionForm>
    </details>
  );
}

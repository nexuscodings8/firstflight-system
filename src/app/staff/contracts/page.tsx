import Link from "next/link";
import { and, desc, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { date, dateTime } from "@/lib/format";
import { uploadSignedContract } from "@/app/contract-actions";
import { ActionForm } from "@/components/action-form";
import { Empty } from "@/components/cards";
import { ReplaceContract } from "@/components/contract-panel";
import { SectionNotices } from "@/components/section-notices";

export const metadata = { title: "Manual contracts" };

// Contracts signed on paper at the office: consultants see their own clients, administrators everyone.
export default async function ManualContracts({ searchParams }: { searchParams: Promise<{ app?: string }> }) {
  const user = await requireUser(["CONSULTANT", "ADMIN"], "/staff/contracts");
  const pick = (await searchParams).app ?? "";
  const scope: SQL[] = user.role === "CONSULTANT" ? [eq(s.applications.consultantId, user.id)] : [];
  // Waiting for a signed copy: at contract signing (or chose office signing), with no contract on file yet.
  const [waiting, uploads] = await Promise.all([
    db.query.applications.findMany({
      where: and(...scope, eq(s.applications.status, "ACTIVE"), or(eq(s.applications.stage, "DOCUMENT_SIGNING"), eq(s.applications.contractSignMode, "OFFICE"))),
      orderBy: [desc(s.applications.contractSignModeAt)], columns: { id: true, reference: true, contractSignMode: true, contractSignModeAt: true, stage: true }, with: { client: { columns: { name: true } }, contracts: { columns: { id: true, kind: true, supersededAt: true } } }, limit: 200,
    }),
    db.query.contracts.findMany({
      where: and(eq(s.contracts.kind, "CONTRACT"), eq(s.contracts.method, "UPLOADED"), isNull(s.contracts.supersededAt), ...(user.role === "CONSULTANT" ? [inArray(s.contracts.applicationId, db.select({ id: s.applications.id }).from(s.applications).where(eq(s.applications.consultantId, user.id)))] : [])),
      orderBy: [desc(s.contracts.createdAt)], limit: 200,
      with: { uploadedBy: { columns: { name: true } }, application: { columns: { id: true, reference: true }, with: { client: { columns: { name: true } }, contracts: { columns: { id: true, kind: true, supersededAt: true } } } } },
    }),
  ]);
  const open = waiting.filter((a) => !a.contracts.some((c) => c.kind === "CONTRACT" && !c.supersededAt));
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-[clamp(26px,3vw,36px)]">Manual contracts</h1>
        <p className="mt-1 max-w-3xl text-sm muted">Contracts clients sign on paper at the office. Upload the scan or photo of the signed copy: it counts as the signed contract, the client is told and can view and download it, and the application moves on. A replaced copy is kept as a previous version.</p>
      </div>
      <SectionNotices user={user} sections={["contracts"]} path="/staff/contracts" limit={5} />

      <section className="card p-6" aria-labelledby="up-h">
        <h2 id="up-h" className="text-xl">Upload a signed contract</h2>
        {open.length ? (
          <ActionForm action={uploadSignedContract} submit="Upload signed contract" className="mt-3 grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className="label" htmlFor="mc-app">Client and application</label>
              <select id="mc-app" name="applicationId" required className="input" defaultValue={open.some((a) => a.id === pick) ? pick : ""}>
                <option value="" disabled>Choose…</option>
                {open.map((a) => <option key={a.id} value={a.id}>{a.client.name} · {a.reference}{a.contractSignMode === "OFFICE" ? " · chose office signing" : ""}</option>)}
              </select></div>
            <div><label className="label" htmlFor="mc-t">Title</label><input id="mc-t" name="title" className="input" placeholder="Service contract (signed at the office)" maxLength={160} /></div>
            <div><label className="label" htmlFor="mc-d">Date the client signed</label><input id="mc-d" type="date" name="signedOn" required className="input" /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="mc-desc">Description (optional)</label><input id="mc-desc" name="description" className="input" maxLength={1000} /></div>
            <div className="sm:col-span-2"><label className="label" htmlFor="mc-f">Scan or photo of the signed contract (PDF, JPG or PNG)</label><input id="mc-f" type="file" name="file" accept="application/pdf,image/jpeg,image/png" required className="input" /></div>
            <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" name="confirm" className="mt-1" /> I confirm the client signed this copy in person.</label>
          </ActionForm>
        ) : <p className="mt-2 text-sm muted">No client is waiting for an office contract upload.</p>}
        {open.length > 0 && (
          <ul className="mt-4 divide-y divide-line text-sm" aria-label="Waiting for a signed copy">
            {open.map((a) => <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2" data-testid="office-waiting"><span><Link className="font-semibold text-brand underline" href={`/staff/applications/${a.id}#contract`}>{a.reference}</Link> · {a.client.name}</span><span className="muted">{a.contractSignMode === "OFFICE" ? `Chose office signing ${a.contractSignModeAt ? date(a.contractSignModeAt) : ""}` : a.contractSignMode === "ONLINE" ? "Chose online signing" : "No choice yet"}</span></li>)}
          </ul>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="ul-h">
        <h2 id="ul-h" className="text-xl">Uploaded contracts</h2>
        {uploads.map((c) => {
          const versions = c.application.contracts.filter((x) => x.kind === "CONTRACT").length;
          return (
            <article key={c.id} className="card p-5" data-testid="manual-contract">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-semibold">{c.title} · {c.application.client.name}</p>
                  <p className="text-sm muted"><Link className="text-brand underline" href={`/staff/applications/${c.application.id}#contract`}>{c.application.reference}</Link> · signed at the office {date(c.signedAt)} · uploaded {dateTime(c.createdAt)} by {c.uploadedBy?.name ?? "staff"}{versions > 1 ? ` · version ${versions} (earlier ones kept)` : ""}</p>
                  {c.description && <p className="text-sm">{c.description}</p>}
                </div>
                <div className="flex gap-2">
                  <a className="btn-ghost btn-sm" href={`/api/files/contract/${c.id}?inline=1`} target="_blank" rel="noopener">Preview</a>
                  <a className="btn-ghost btn-sm" href={`/api/files/contract/${c.id}`}>Download</a>
                </div>
              </div>
              <ReplaceContract appId={c.application.id} current={c} />
            </article>
          );
        })}
        {!uploads.length && <Empty title="No manual contracts uploaded yet" />}
      </section>
    </div>
  );
}

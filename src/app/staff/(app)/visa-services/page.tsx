import Link from "next/link";
import { asc, desc, isNotNull } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { countryName } from "@/lib/locations";
import { REQUIREMENT_TEXT, VISA_STAGES, VISA_STAGE_LABEL, outcomesText, type VisaStage } from "@/lib/visa-flow";
import { dateTime } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { VisaFormEditor } from "@/components/visa-form-editor";
import { saveVisaCategory } from "./actions";

export const metadata = { title: "Visa services" };

function CategoryFields({ c }: { c?: typeof s.visaCategories.$inferSelect }) {
  const p = c?.id ?? "new";
  const req = (name: string, v: string) => <select id={`${p}-${name}`} name={name} className="input" defaultValue={v}>{Object.entries(REQUIREMENT_TEXT).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>;
  return (
    <>
      {c ? <input type="hidden" name="id" value={c.id} /> : <div><label className="label" htmlFor="new-name">Category name</label><input id="new-name" name="name" className="input" required maxLength={60} placeholder="e.g. Student visa" /></div>}
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor={`${p}-appointmentRequirement`}>Appointment</label>{req("appointmentRequirement", c?.appointmentRequirement ?? "REQUIRED")}</div>
        <div><label className="label" htmlFor={`${p}-biometricsRequirement`}>Biometrics</label>{req("biometricsRequirement", c?.biometricsRequirement ?? "REQUIRED")}</div>
      </div>
      <div><label className="label" htmlFor={`${p}-description`}>Description (optional)</label><input id={`${p}-description`} name="description" className="input" maxLength={1000} defaultValue={c?.description ?? ""} /></div>
      <div><label className="label" htmlFor={`${p}-processingNotes`}>Processing requirements (shown to staff and the client)</label><textarea id={`${p}-processingNotes`} name="processingNotes" rows={2} className="input" maxLength={1000} defaultValue={c?.processingNotes ?? ""} /></div>
      <div><label className="label" htmlFor={`${p}-outcomes`}>Decision outcomes (one per line: Name = APPROVED, REJECTED, WITHDRAWN or OTHER)</label><textarea id={`${p}-outcomes`} name="outcomes" rows={3} className="input font-mono text-xs" defaultValue={outcomesText(c?.outcomes ?? [{ label: "Approved", result: "APPROVED" }, { label: "Rejected", result: "REJECTED" }])} /></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={c?.active ?? true} className="accent-brand" /> Offered to clients</label>
    </>
  );
}

export default async function VisaServicesPage() {
  await requireUser(["ADMIN"], "/staff/visa-services");
  const [cats, guidance, forms, apps] = await Promise.all([
    db.query.visaCategories.findMany({ orderBy: [asc(s.visaCategories.sortOrder), asc(s.visaCategories.name)] }),
    db.query.visaGuidance.findMany({ orderBy: [asc(s.visaGuidance.destinationIso)], with: { requirements: { columns: { mandatory: true } } } }),
    db.query.visaForms.findMany({ orderBy: [desc(s.visaForms.updatedAt)], with: { updatedBy: { columns: { name: true } } } }),
    db.query.applications.findMany({ where: isNotNull(s.applications.visaStage), orderBy: [desc(s.applications.updatedAt)], limit: 200,
      with: { client: { columns: { name: true } }, consultant: { columns: { name: true } }, visaCase: { columns: { categoryName: true, destinationName: true } } } }),
  ]);
  const catName = new Map(cats.map((c) => [c.id, c.name]));
  const destinations = [...new Map(guidance.map((g) => [g.destinationIso, { iso: g.destinationIso, name: countryName(g.destinationIso) }])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const active = apps.filter((a) => a.status === "ACTIVE");
  return (
    <div className="grid gap-6">
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Visa services</h1><p className="mt-1 max-w-3xl text-sm muted">Every visa category follows the same six-stage workflow. Configure here what each category needs. Changes apply to new applications; applications in progress keep the requirements they started with.</p></div>

      <section className="card p-5" aria-labelledby="mon-h">
        <h2 id="mon-h" className="text-xl">Visa applications in progress</h2>
        <ul className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6" data-testid="visa-stage-counts">{VISA_STAGES.map((st, i) => <li key={st} className="rounded-xl bg-mist p-3 text-sm"><span className="muted">{i + 1}. {VISA_STAGE_LABEL[st]}</span><strong className="block font-display text-2xl">{active.filter((a) => a.visaStage === st).length}</strong></li>)}</ul>
        <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[720px] text-sm"><thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Application</th><th className="py-2 pr-3">Client</th><th className="py-2 pr-3">Visa</th><th className="py-2 pr-3">Stage</th><th className="py-2 pr-3">Consultant</th><th className="py-2">Status</th></tr></thead>
          <tbody className="divide-y divide-line">{apps.map((a) => <tr key={a.id} data-testid="visa-app-row"><td className="py-2 pr-3"><Link className="font-mono text-xs text-brand underline" href={`/staff/applications/${a.id}`}>{a.reference}</Link></td><td className="py-2 pr-3">{a.client.name}</td><td className="py-2 pr-3">{a.visaCase?.categoryName} · {a.visaCase?.destinationName}</td><td className="py-2 pr-3">{VISA_STAGE_LABEL[a.visaStage as VisaStage]}</td><td className="py-2 pr-3">{a.consultant?.name ?? <span className="text-amber-700">Not assigned</span>}</td><td className="py-2">{a.status.toLowerCase().replace("_", " ")}</td></tr>)}</tbody></table>
          {!apps.length && <p className="mt-2 text-sm muted">No visa applications yet.</p>}</div>
      </section>

      <section className="card p-5" aria-labelledby="cat-h">
        <h2 id="cat-h" className="text-xl">Visa categories</h2>
        <div className="mt-3 grid gap-3">{cats.map((c) => (
          <details key={c.id} className="rounded-xl border border-line p-4" data-testid="visa-category">
            <summary className="cursor-pointer"><strong>{c.name}</strong> <span className="text-sm muted">· appointment {REQUIREMENT_TEXT[c.appointmentRequirement].toLowerCase()} · biometrics {REQUIREMENT_TEXT[c.biometricsRequirement].toLowerCase()} · {guidance.filter((g) => g.categoryId === c.id).length} destination(s) · {forms.filter((f) => f.categoryId === c.id && f.active).length} active form(s){c.active ? "" : " · not offered"}</span></summary>
            <ActionForm action={saveVisaCategory} submit={`Save ${c.name}`} className="mt-3 grid gap-3" resetOnSuccess={false}><CategoryFields c={c} /></ActionForm>
          </details>))}</div>
        <details className="mt-4 rounded-xl bg-mist p-4"><summary className="cursor-pointer font-semibold text-brand">Add a visa category</summary>
          <ActionForm action={saveVisaCategory} submit="Add the category" className="mt-3 grid gap-3"><CategoryFields /></ActionForm></details>
      </section>

      <section className="card p-5" aria-labelledby="dest-h">
        <div className="flex flex-wrap items-end justify-between gap-2"><h2 id="dest-h" className="text-xl">Destinations and required documents</h2><Link className="btn-ghost btn-sm" href="/staff/content/visa-guidance/new">Link a category to a destination</Link></div>
        <p className="mt-1 text-sm muted">Each entry links a visa category to a destination country (optionally one city) with its own document checklist. Clients choose them in the visa checker.</p>
        <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[640px] text-sm"><thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Destination</th><th className="py-2 pr-3">Category</th><th className="py-2 pr-3">Documents</th><th className="py-2 pr-3">Status</th><th className="py-2" /></tr></thead>
          <tbody className="divide-y divide-line">{guidance.map((g) => <tr key={g.id} data-testid="visa-destination"><td className="py-2 pr-3">{countryName(g.destinationIso)}{g.destinationCity ? ` · ${g.destinationCity}` : ""}</td><td className="py-2 pr-3">{catName.get(g.categoryId)}</td><td className="py-2 pr-3">{g.requirements.length} ({g.requirements.filter((r) => r.mandatory).length} required)</td><td className="py-2 pr-3">{g.status.toLowerCase()}</td><td className="py-2"><Link className="text-brand underline" href={`/staff/content/visa-guidance/${g.id}`}>Edit documents</Link></td></tr>)}</tbody></table></div>
      </section>

      <section id="forms" className="card p-5" aria-labelledby="forms-h">
        <h2 id="forms-h" className="text-xl">Visa application forms</h2>
        <p className="mt-1 text-sm muted">Sent automatically to the client once every required document is valid. A form for one destination is used before one for every destination.</p>
        <div className="mt-3 grid gap-3">{forms.map((f) => (
          <details key={f.id} className="rounded-xl border border-line p-4" data-testid="visa-form-config">
            <summary className="cursor-pointer"><strong>{f.title}</strong> <span className="text-sm muted">· {catName.get(f.categoryId)} · {f.destinationIso ? countryName(f.destinationIso) : "every destination"} · version {f.version} · {f.fields.length} questions{f.active ? "" : " · inactive"} · updated {dateTime(f.updatedAt)} by {f.updatedBy.name}</span>{f.templateKey && <> · <a className="text-sm text-brand underline" href={`/api/files/visa-form-file/${f.id}`}>official form</a></>}</summary>
            <div className="mt-3"><VisaFormEditor idPrefix={`vf${f.id.slice(0, 6)}`} form={{ id: f.id, categoryId: f.categoryId, destinationIso: f.destinationIso, title: f.title, instructions: f.instructions, fields: f.fields, active: f.active, templateName: f.templateName }} categories={cats} destinations={destinations} /></div>
          </details>))}</div>
        <details className="mt-4 rounded-xl bg-mist p-4" open={!forms.length}><summary className="cursor-pointer font-semibold text-brand">Add a visa form</summary>
          <div className="mt-3"><VisaFormEditor idPrefix="vfnew" categories={cats} destinations={destinations} /></div></details>
      </section>
    </div>
  );
}

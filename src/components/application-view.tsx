import { STAGE_LABEL, dateTime, label } from "@/lib/format";
import type { FullApplication } from "@/lib/applications";
import { StageTracker, VisaTracker } from "./stage-tracker";
import { BoardingPass } from "./boarding-pass";
import { UploadForm } from "./upload-form";
import { Icon } from "./icons";
import { SectionJump } from "./section-jump";

const STATE: Record<string, [string, string]> = {
  PENDING: ["To upload", "bg-slate-100 text-slate-700"], REQUESTED: ["Requested by consultant", "bg-amber-50 text-amber-800"],
  UPLOADED: ["Uploaded, awaiting check", "bg-blue-50 text-brand"], VERIFIED: ["Verified", "bg-emerald-50 text-emerald-700"], REJECTED: ["Please re-upload", "bg-red-50 text-red-700"],
};

/** Shared application view. `mode` decides what is visible: clients never see internal notes. */
/**
 * The panels a page adds to each section of the application view. Every panel keeps its own behaviour and anchor;
 * only where it is shown changes. Empty sections are left out (and out of the "On this page" bar).
 */
export type ViewGroups = Partial<Record<"overview" | "progress" | "payments" | "contracts" | "communication" | "final" | "history", React.ReactNode>>;

export function ApplicationView({ app, mode, canUpload, itemTools, checklistFooter, updatesFooter, groups = {}, stub, nextStep }: {
  app: FullApplication; mode: "client" | "staff"; canUpload: boolean;
  stub?: React.ReactNode; nextStep?: string; // boarding-pass stub content and the "Next step" callout
  itemTools?: (item: FullApplication["checklist"][number]) => React.ReactNode; // staff review controls per document
  checklistFooter?: React.ReactNode; updatesFooter?: React.ReactNode; groups?: ViewGroups;
}) {
  const sel = app.selection as { title: string; details: [string, string][] };
  const updates = app.updates.filter((u) => mode === "staff" || u.visibility === "CLIENT");
  const missing = app.checklist.filter((c) => c.mandatory && !["UPLOADED", "VERIFIED"].includes(c.state)).length;
  const docs = (
        <section className="card p-6" id="documents-checklist">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-xl">Document checklist</h2><p className="text-sm muted">{missing ? `${missing} required document${missing === 1 ? "" : "s"} still needed` : "All required documents received"}</p></div>
          <ul className="mt-3 divide-y divide-line">
            {app.checklist.map((c) => {
              const [t, cls] = STATE[c.state];
              return (
                <li key={c.id} className="py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{c.label}{!c.mandatory && <span className="ml-2 text-xs font-normal muted">Optional</span>}</span><span className={`badge ${cls}`}>{t}</span></div>
                  {c.note && <p className="mt-1 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{c.note}</p>}
                  {c.documents.length > 0 && <ul className="mt-2 space-y-1 text-sm">{c.documents.map((d) => <li key={d.id} className="flex flex-wrap items-center gap-x-2"><a className="inline-flex items-center gap-1.5 text-brand underline" href={`/${mode === "client" ? "portal" : "staff"}/viewer/document/${d.id}`}><Icon name="file" className="size-4" />{d.fileName}</a><span className="muted">· {dateTime(d.createdAt)}</span><a className="text-xs font-semibold text-brand underline" href={`/api/documents/${d.id}`}>Download</a></li>)}</ul>}
                  {c.reviewedAt && (c.state === "VERIFIED" || c.state === "REJECTED") && <p className="mt-1 text-xs muted">{c.state === "VERIFIED" ? "Verified" : "Rejected"} by {c.reviewedBy?.name ?? "staff"} on {dateTime(c.reviewedAt)}</p>}
                  {canUpload && app.status === "ACTIVE" && c.state !== "VERIFIED" && <UploadForm applicationId={app.id} itemId={c.id} label={c.label} />}
                  {itemTools?.(c)}
                </li>
              );
            })}
          </ul>
          {!app.checklist.length && <p className="mt-3 text-sm muted">Your consultant will add the documents needed.</p>}
          {checklistFooter}
        </section>
  );
  const updatesCard = (
        <section className="card p-6">
          <h2 className="text-xl">Updates</h2>
          <ul className="mt-3 space-y-3">
            {updates.map((u) => <li key={u.id} className={`rounded-xl p-3 ${u.visibility === "INTERNAL" ? "border border-dashed border-amber-400 bg-amber-50" : "bg-mist"}`}>{u.visibility === "INTERNAL" && <p className="text-xs font-bold text-amber-800">Internal note</p>}<p>{u.body}</p><p className="mt-1 text-xs muted">{u.author.name} · {dateTime(u.createdAt)}</p></li>)}
          </ul>
          {!updates.length && <p className="mt-3 text-sm muted">No updates yet. Your consultant will post progress here.</p>}
          {updatesFooter}
        </section>
  );
  const sections: [string, string, string, React.ReactNode][] = [
    ["sec-overview", "Overview", "user", <>
        <BoardingPass app={app} stub={stub} headingLevel="h1" />
        {sel.details.length > 0 && <dl className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr))]">{sel.details.map(([k, v]) => <div key={k} className="rounded-xl border border-line bg-white p-3"><dt className="text-xs muted">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>}
        <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-6" data-testid="overview-details">
          <h2 className="text-xl">{mode === "client" ? "Your details" : "Client details"}</h2>
          <dl className="mt-3 grid gap-3 text-sm [grid-template-columns:repeat(auto-fit,minmax(min(100%,11rem),1fr))]">
            <div><dt className="muted">Name</dt><dd className="font-semibold [overflow-wrap:anywhere]">{app.client.name}</dd></div>
            <div><dt className="muted">Email</dt><dd className="font-semibold [overflow-wrap:anywhere]">{app.client.email}</dd></div>
            <div><dt className="muted">Phone</dt><dd className="font-semibold">{app.client.phone ?? "—"}</dd></div>
            <div><dt className="muted">Reference</dt><dd className="font-mono font-semibold">{app.reference}</dd></div>
            <div><dt className="muted">Service</dt><dd className="font-semibold">{sel.title}</dd></div>
            <div><dt className="muted">Current status</dt><dd className="font-semibold" data-testid="overview-status">{label(app.status)}{app.status !== "COMPLETED" ? ` · ${STAGE_LABEL[app.stage]}` : ""}</dd></div>
          </dl>
          {mode === "client" && <p className="mt-3 text-xs muted">To change your contact details, go to <a className="text-brand underline" href="/portal/profile">Profile and settings</a>.</p>}
        </section>
          {groups.overview}
        </div>
      </>],
    ["sec-progress", mode === "client" ? "Progress and next steps" : "Progress", "plane", <>
        <section className="card p-6" aria-label="Application progress">{app.visaStage ? <VisaTracker visaStage={app.visaStage} status={app.status} decided={!!app.visaCase?.decisionAt} /> : <StageTracker stage={app.stage} status={app.status} />}</section>
        {nextStep && <section className="rounded-2xl border border-line border-l-4 border-l-gold bg-white p-5 shadow-sm"><h2 className="text-lg">Next step</h2><p className="mt-1">{nextStep}</p></section>}
        {groups.progress}
      </>],
    ["sec-documents", "Documents", "doc", docs],
    ["sec-payments", "Payments and invoices", "wallet", groups.payments],
    ["sec-contracts", "Contracts and agreements", "file", groups.contracts],
    ["sec-communication", "Appointments and updates", "calendar", <>
        <div className="grid gap-6 lg:grid-cols-2">{updatesCard}{groups.communication}</div>
      </>],
    ["sec-final", "Final collection, refunds and other services", "checkcircle", groups.final],
    ["sec-history", "History", "clock", groups.history],
  ];
  const shown = sections.filter(([, , , node]) => !empty(node));
  return (
    <div className="grid min-w-0 gap-8 [&>*]:min-w-0">
      <SectionJump items={shown.map(([id, title]) => [id, title] as [string, string])} />
      {shown.map(([id, title, icon, node]) => (
        <section key={id} id={id} className="grid min-w-0 scroll-mt-24 gap-6 [&>*]:min-w-0" data-section={id}>
          <h2 id={`${id}-h`} className="flex items-center gap-2.5 border-b-2 border-line pb-2 text-[clamp(20px,2.2vw,26px)]"><span className="grid size-9 place-items-center rounded-lg bg-brand/10 text-brand"><Icon name={icon} className="size-5" /></span>{title}</h2>
          {node}
        </section>
      ))}
    </div>
  );
}

/** True when a section has nothing to show (no panel given, or only empty fragments / false). */
function empty(node: React.ReactNode): boolean {
  if (node === null || node === undefined || node === false || node === "") return true;
  if (Array.isArray(node)) return node.every(empty);
  return false;
}

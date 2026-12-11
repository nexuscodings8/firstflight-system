import Link from "next/link";
import { rateOptions } from "@/lib/fx";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { canManageFinance, canUploadToApplication, canViewApplication, canWorkOnCase } from "@/lib/permissions";
import { loadApplication, stepFacts } from "@/lib/applications";
import { dateTime } from "@/lib/format";
import { ApplicationView } from "@/components/application-view";
import { InvoicesPanel } from "@/components/invoices-panel";
import { paidStub } from "@/components/paid-stub";
import { clearance } from "@/components/clearance-badge";
import { nextStep } from "@/lib/next-step";
import { nowMs } from "@/lib/finance";
import { RequestsPanel } from "@/components/requests-panel";
import { AssignmentPanel } from "@/components/assignment-panel";
import { ContractPanel } from "@/components/contract-panel";
import { AppointmentsPanel } from "@/components/appointments-panel";
import { OfferPanel } from "@/components/offer-panel";
import { HistoricalPanel } from "@/components/historical-panel";
import { PreviousRecordsPanel } from "@/components/previous-records-panel";
import { CompletionBox } from "@/components/completion-box";
import { ServedByBox } from "@/components/served-by-box";
import { VisaPanel } from "@/components/visa-panel";
import { VisaFlowPanel } from "@/components/visa-flow-panel";
import { PortalAccessBox } from "@/components/portal-access-box";
import { visaBlock } from "@/lib/visa";
import { FinalPanel } from "@/components/final-panel";
import { SectionNotices } from "@/components/section-notices";
import type { Section } from "@/lib/notice-sections";
import { getRefundPolicy } from "@/lib/settings";
import { getOffice } from "@/lib/settings";
import { refundInfo } from "@/lib/refund-info";
import { OPEN_STATES } from "@/lib/refunds";
import { RefundForm } from "@/components/refund-form";
import { openAppThread } from "@/app/staff/(app)/messages/actions";
import { matchingRules } from "@/lib/fees";
import { scopeOf } from "@/lib/fee-scope";
import { ProgressForm, RequestDocumentForm, ReviewControls, UpdateForm } from "@/components/case-tools";

import { HOLD_TEXT } from "@/lib/app-status";
import { StatusHistory } from "@/components/status-history";
import { DeleteApplication } from "@/components/delete-application";
import { applicationBlockers } from "@/lib/deletion";

export const metadata = { title: "Application" };

// Consultants see that finance work happened, never the amounts or references.
const FINANCIAL = /^(fee|invoice|payment|refund)\./;
const GENERIC: Record<string, string> = { fee: "set up the service fee plan", invoice: "updated an invoice", payment: "recorded a payment", refund: "updated a refund request" };

export default async function StaffApplication({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser(["ADMIN", "CONSULTANT", "FINANCE"], `/staff/applications/${id}`);
  const app = await loadApplication(id);
  if (!app || !canViewApplication(user, app)) notFound();
  const work = canWorkOnCase(user, app);
  const finance = canManageFinance(user);
  const rules = finance ? matchingRules(await db.select().from(s.feeRules), await scopeOf(app)) : [];
  const paper = work || finance ? await refundInfo(app) : null;
  const history = await db.query.activities.findMany({ where: eq(s.activities.applicationId, app.id), orderBy: [desc(s.activities.createdAt)], limit: 40, with: { actor: { columns: { name: true } } } });
  const n = (sections: Section[]) => <SectionNotices user={user} sections={sections} applicationId={app.id} path={`/staff/applications/${app.id}`} />;
  return (
    <>
      <Link href="/staff/applications" className="mb-4 inline-flex text-sm font-semibold text-brand underline">← Back to list</Link>
      <p className="mb-4 text-sm muted">Client: <strong className="text-ink">{app.client.name}</strong> · {app.client.email}{app.client.phone ? ` · ${app.client.phone}` : ""}</p>
      {!work && user.role === "CONSULTANT" && <p className="mb-4 rounded-2xl bg-gold/15 p-4 text-sm">You can view this application, but only its assigned consultant can change it.</p>}
      {app.status === "ON_HOLD" && <p role="status" className="mb-4 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 font-semibold text-amber-900" data-testid="hold-banner">{HOLD_TEXT} <span className="font-normal">Finance or an administrator decides on the request; until then nothing on this application can be changed.{user.role !== "CONSULTANT" ? <> <Link className="text-brand underline" href="/staff/refunds">Open Refunds</Link></> : null}</span></p>}
      {app.closedReason === "REFUND_ACCEPTED" && <p className="mb-4 rounded-2xl bg-slate-100 p-4 text-sm font-semibold text-slate-700" data-testid="closed-banner">Refund accepted: the remaining process of this application is permanently closed. Its history is kept.</p>}
      <ApplicationView
        app={app} mode="staff" canUpload={canUploadToApplication(user, app)}
        stub={finance ? paidStub(app) : (() => { const [t, c] = clearance(app.invoices, nowMs()); return <><span className="muted">Payment clearance</span><span className={`badge ${c}`}>{t}</span></>; })()}
        nextStep={nextStep({ ...app, ...stepFacts(app) }, "staff")}
        itemTools={work ? (c) => (c.documents.length > 0 && (c.state === "UPLOADED" || c.state === "REJECTED") ? <ReviewControls applicationId={app.id} itemId={c.id} label={c.label} /> : null) : undefined}
        checklistFooter={work && app.status === "ACTIVE" ? <details className="mt-4 rounded-xl bg-mist p-4"><summary className="cursor-pointer font-semibold text-brand">Request another document</summary><div className="mt-3"><RequestDocumentForm applicationId={app.id} /></div></details> : undefined}
        updatesFooter={work ? <div className="mt-5 border-t border-line pt-4"><h3 className="mb-2 text-base">Post an update or note</h3><UpdateForm applicationId={app.id} /></div> : undefined}
        groups={{
          overview: <>
        {user.role !== "FINANCE" && <AssignmentPanel app={app} admin={user.role === "ADMIN"} />}
        <ServedByBox app={app} admin={user.role === "ADMIN"} commission={(await db.query.commissions.findFirst({ where: and(eq(s.commissions.applicationId, app.id), eq(s.commissions.kind, "SERVICE"), ne(s.commissions.status, "CANCELLED")), columns: { reference: true, status: true, amount: true, currency: true } })) ?? null}
          consultants={user.role === "ADMIN" ? await db.select({ id: s.users.id, name: s.users.name, active: s.users.active }).from(s.users).where(eq(s.users.role, "CONSULTANT")).orderBy(desc(s.users.active), asc(s.users.name)) : []} />
        <PreviousRecordsPanel app={app} canWork={work} />
          </>,
          progress: <>
          {work && <section className="card p-6">{user.role !== "FINANCE" && <div className="mb-4"><PortalAccessBox clientId={app.clientId} canAct /></div>}{user.role !== "FINANCE" && <p className="mb-4 rounded-xl bg-mist p-3 text-sm">Client paid you or the office directly? <Link className="font-semibold text-brand underline" href={`/staff/record-payment?app=${app.id}`} data-testid="record-payment-link">Record client payment</Link> for Finance to approve.</p>}<h2 className="mb-3 text-xl">Progress</h2>{app.status === "ON_HOLD" ? <p className="text-sm font-semibold text-amber-900" data-testid="progress-suspended">{HOLD_TEXT}</p> : <ProgressForm applicationId={app.id} stage={app.stage} status={app.status} visaFlow={!!app.visaStage} admin={user.role === "ADMIN"} closedRefund={app.closedReason === "REFUND_ACCEPTED"} />}</section>}
        <VisaFlowPanel app={app} mode="staff" canWork={work} role={user.role} notices={n(["visa"])} blockedReason={app.visaStage === "FORM_COMPLETED" ? await visaBlock(db, app.id, "APPOINTMENT") : null} />
        {user.role !== "FINANCE" && !app.visaStage && <VisaPanel app={app} mode="staff" canWork={work} notices={n(["visa"])} />}
        <OfferPanel app={app} mode="staff" canWork={work} notices={n(["offer"])} />
          </>,
          payments: <>
          <InvoicesPanel app={app} mode={finance ? "finance" : "summary"} rules={rules} rates={await rateOptions()} notices={n(["payments"])} />
        <HistoricalPanel app={app} finance={finance || user.role === "ADMIN"} />
          </>,
          contracts: <>
          <ContractPanel app={app} mode="staff" canWork={work} role={user.role} seeMoney={finance || user.role === "ADMIN"} notices={n(["contracts"])} />
          </>,
          communication: <>
          {user.role !== "FINANCE" && <AppointmentsPanel app={app} mode="staff" canWork={work} office={work ? await getOffice() : undefined} notices={n(["appointments"])} />}
        <section className="card flex flex-wrap items-center justify-between gap-3 p-6" aria-labelledby="disc-h">
          <div><h2 id="disc-h" className="text-xl">Internal discussion</h2><p className="text-sm muted">Staff-only threads about this client. The client never sees them.</p></div>
          <div className="flex flex-wrap gap-2">
            <form action={openAppThread}><input type="hidden" name="applicationId" value={app.id} /><button className="btn-primary btn-sm">Open team thread</button></form>
            {(finance || user.role === "ADMIN") && <form action={openAppThread}><input type="hidden" name="applicationId" value={app.id} /><input type="hidden" name="private" value="1" /><button className="btn-ghost btn-sm">Finance-only thread</button></form>}
          </div>
        </section>
          </>,
          final: <>
        {user.role !== "FINANCE" && <FinalPanel app={app} mode="staff" canWork={work} notices={n(["final"])} />}
        <CompletionBox app={app} policy={await getRefundPolicy(app.service)} admin={user.role === "ADMIN"} />
        <RequestsPanel app={app} mode="staff" canDecide={work} seeRefunds={finance} notices={n(["refunds", "reapplication"])} />
        {(work || finance) && paper && (paper.refundOpen || paper.allowReapplication) && !app.refunds.some((r) => OPEN_STATES.includes(r.state)) && (
          <details className="card p-6">
            <summary className="cursor-pointer text-lg font-semibold text-brand">Record a paper refund or reapplication form</summary>
            <p className="mt-2 text-sm muted">{paper.elig.text} Clients can print the blank form from <a className="font-semibold text-brand underline" href="/forms/refund">/forms/refund</a>.</p>
            <div className="mt-3"><RefundForm applicationId={app.id} invoices={app.invoices} allowReapplication={paper.allowReapplication} refundOpen={paper.refundOpen} mode="paper" clientName={app.client.name} /></div>
          </details>
        )}
          </>,
          history: <>
        <StatusHistory applicationId={app.id} current={{ stage: app.stage, status: app.status }} />
        <section className="card p-6">
          <h2 className="text-xl">History</h2>
          <ol className="mt-3 space-y-2 text-sm">
            {history.map((h) => <li key={h.id} className="flex flex-wrap gap-x-3 border-b border-line pb-2"><span className="w-40 shrink-0 muted">{dateTime(h.createdAt)}</span><span className="flex-1">{finance || !FINANCIAL.test(h.action) ? h.summary : `${h.actor?.name ?? "Finance"} ${GENERIC[h.action.split(".")[0]] ?? "updated payments"}`}</span></li>)}
          </ol>
          {!history.length && <p className="mt-2 text-sm muted">No activity recorded yet.</p>}
        </section>
            {user.role === "ADMIN" && <DeleteApplication id={app.id} reference={app.reference} blockers={await applicationBlockers(app.id)} />}
          </>,
        }}
      />
    </>
  );
}

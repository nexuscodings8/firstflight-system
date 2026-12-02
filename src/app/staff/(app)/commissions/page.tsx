import Link from "next/link";
import { and, asc, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { date, money, SERVICE_LABEL } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/finance";
import { fromC, STATUS_LABEL, summarize, rwf } from "@/lib/commission-calc";
import { getCommissionRate } from "@/lib/commissions";
import { ActionForm } from "@/components/action-form";
import { Kpi, KpiRow } from "@/components/shell/app-shell";
import { Empty } from "@/components/cards";
import { SectionNotices } from "@/components/section-notices";
import { addAdjustment, approveCommissions, cancelCommission, correctCommission, recordCommissionPayment, reverseCommission, setCommissionRate, verifyCommissions } from "./actions";

export const metadata = { title: "Commissions" };
const rc = (c: number) => rwf(fromC(c)); // cents
const BADGE: Record<string, string> = { PENDING: "bg-amber-50 text-amber-800", EARNED: "bg-blue-50 text-brand", APPROVED: "bg-blue-50 text-brand", PARTIALLY_PAID: "bg-gold/25 text-ink", PAID: "bg-emerald-50 text-emerald-700", ADJUSTED: "bg-purple-50 text-purple-800", CANCELLED: "bg-slate-100 text-slate-600", REVERSED: "bg-red-50 text-red-700" };
const Badge = ({ st, adjusted }: { st: string; adjusted?: boolean }) => <span className="inline-flex flex-wrap gap-1"><span className={`badge ${BADGE[st]}`} data-testid="commission-status">{STATUS_LABEL[st]}</span>{adjusted && st !== "ADJUSTED" && <span className={`badge ${BADGE.ADJUSTED}`}>Adjusted</span>}</span>;

type Row = Awaited<ReturnType<typeof loadRecords>>[number];
const loadRecords = (where: SQL | undefined) => db.query.commissions.findMany({
  where, orderBy: [desc(s.commissions.earnedOn)], limit: 500,
  with: { consultant: { columns: { id: true, name: true, employeeNumber: true } }, client: { columns: { name: true } }, application: { columns: { id: true, reference: true } }, allocations: { with: { payment: { columns: { paidOn: true, reference: true } } } } },
});
const lastPaid = (r: Row) => r.allocations.map((a) => a.payment.paidOn).sort((a, b) => +b - +a)[0] ?? null;

function Records({ rows, manage, select }: { rows: Row[]; manage: boolean; select?: boolean }) {
  if (!rows.length) return <Empty title="No commission records" />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[960px] text-sm">
        <thead className="text-left text-xs uppercase tracking-wide muted"><tr>
          {select && <th className="py-2 pr-2"><span className="sr-only">Select</span></th>}
          <th className="py-2 pr-3">Record</th>{manage && <th className="py-2 pr-3">Consultant</th>}<th className="py-2 pr-3">Client</th><th className="py-2 pr-3">Reference</th><th className="py-2 pr-3">Service</th><th className="py-2 pr-3 text-right">Initial payment</th><th className="py-2 pr-3">Payment approved</th><th className="py-2 pr-3 text-right">Commission</th><th className="py-2 pr-3">Generated</th><th className="py-2 pr-3">Status</th><th className="py-2">Paid</th>
        </tr></thead>
        <tbody className="divide-y divide-line">{rows.map((r) => {
          const rem = Number(r.amount) - Number(r.paidAmount);
          return (
            <tr key={r.id} data-testid="commission-row" data-ref={r.reference}>
              {select && <td className="py-2 pr-2"><input type="checkbox" name="ids" value={r.id} aria-label={`Select ${r.reference}`} className="size-4 accent-brand" /></td>}
              <td className="py-2 pr-3 font-mono text-xs">{r.reference}{r.kind === "ADJUSTMENT" && <span className="block font-sans text-xs muted">Adjustment: {r.reason}</span>}</td>
              {manage && <td className="py-2 pr-3">{r.consultant.name}<span className="block font-mono text-xs muted">{r.consultant.employeeNumber}</span></td>}
              <td className="py-2 pr-3">{r.client?.name ?? "-"}</td>
              <td className="py-2 pr-3">{r.application ? (manage ? <Link className="text-brand underline" href={`/staff/applications/${r.application.id}`}>{r.application.reference}</Link> : r.application.reference) : "-"}</td>
              <td className="py-2 pr-3">{r.service ? SERVICE_LABEL[r.service] : "-"}</td>
              <td className="py-2 pr-3 text-right" data-testid="commission-trigger">{r.triggerAmount ? money(r.triggerAmount, r.triggerCurrency ?? "RWF") : "-"}{r.kind === "INSTALMENT" && <span className="block text-xs muted">Later instalment</span>}</td>
              <td className="py-2 pr-3" data-testid="commission-approved-on">{r.paymentApprovedAt ? date(r.paymentApprovedAt) : r.kind === "ADJUSTMENT" ? "-" : <span className="text-xs muted">Before this rule (service completed)</span>}</td>
              <td className="py-2 pr-3 text-right font-semibold" data-testid="commission-amount">{rwf(r.amount)}</td>
              <td className="py-2 pr-3">{date(r.createdAt)}</td>
              <td className="py-2 pr-3"><Badge st={r.status} adjusted={r.adjusted} />{(r.status === "CANCELLED" || r.status === "REVERSED") && r.cancelReason && <span className="block text-xs muted">{r.cancelReason}</span>}</td>
              <td className="py-2">{Number(r.paidAmount) !== 0 ? <>{rwf(r.paidAmount)}{lastPaid(r) ? ` on ${date(lastPaid(r))}` : ""}{rem > 0 && r.status !== "CANCELLED" && r.status !== "REVERSED" ? <span className="block text-xs muted">{rwf(rem)} left</span> : null}</> : "-"}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}

function Summary({ a, testid }: { a: ReturnType<typeof summarize>; testid: string }) {
  return (
    <div data-testid={testid}>
      <KpiRow>
        <Kpi label="Total earned" value={<span data-testid="sum-earned">{rc(a.earned + a.adjustments)}</span>} icon="money" />
        <Kpi label="Total paid" value={<span data-testid="sum-paid">{rc(a.paid)}</span>} icon="checkcircle" tone={2} />
        <Kpi label="Outstanding balance" value={<span data-testid="sum-outstanding">{rc(a.outstanding)}</span>} icon="wallet" tone={1} />
        <Kpi label="Pending approval" value={<span data-testid="sum-pending">{rc(a.pending)}</span>} icon="clock" tone={3} />
      </KpiRow>
      <p className="mt-2 text-sm muted">Earned includes adjustments ({rc(a.adjustments)}). Approved and ready to pay: <strong data-testid="sum-payable">{rc(a.payable)}</strong>.</p>
    </div>
  );
}

export default async function CommissionsPage({ searchParams }: { searchParams: Promise<{ consultant?: string; status?: string; q?: string }> }) {
  const me = await requireUser(["CONSULTANT", "FINANCE", "ADMIN"], "/staff/commissions");
  const sp = await searchParams;
  const rate = await getCommissionRate();

  if (me.role === "CONSULTANT") {
    // My Commissions: the consultant's own records and payments only; nothing here can change them.
    const [rows, payments] = await Promise.all([
      loadRecords(eq(s.commissions.consultantId, me.id)),
      db.query.commissionPayments.findMany({ where: eq(s.commissionPayments.consultantId, me.id), orderBy: [desc(s.commissionPayments.paidOn), desc(s.commissionPayments.createdAt)], with: { allocations: { with: { commission: { columns: { reference: true } } } } } }),
    ]);
    const a = summarize(rows, payments);
    return (
      <div className="grid gap-5">
        <div><h1 className="text-[clamp(26px,3vw,36px)]">My Commissions</h1>
          <p className="mt-1 max-w-3xl text-sm muted">You earn {rwf(String(rate.amount))} for each client you serve, as soon as Finance approves the payment that settles the client&apos;s initial instalment{rate.everyInstalment ? " (and for each later instalment approved)" : ""}. Finance then approves it for payment and pays it. Only Finance or an administrator can change, approve or reverse a commission. Employee Number: <span className="font-mono font-semibold text-ink">{me.employeeNumber}</span></p></div>
        <SectionNotices user={me} sections={["commissions"]} path="/staff/commissions" limit={5} />
        <Summary a={a} testid="my-summary" />
        <section className="card p-5" aria-labelledby="mc-h"><h2 id="mc-h" className="mb-3 text-xl">Commission records</h2><Records rows={rows.filter((r) => r.kind !== "ADJUSTMENT")} manage={false} /></section>
        <section className="card p-5" aria-labelledby="ma-h"><h2 id="ma-h" className="mb-3 text-xl">Adjustments</h2>
          {rows.some((r) => r.kind === "ADJUSTMENT") ? <Records rows={rows.filter((r) => r.kind === "ADJUSTMENT")} manage={false} /> : <p className="text-sm muted">No adjustments.</p>}</section>
        <section id="payments" className="card p-5" aria-labelledby="mp-h"><h2 id="mp-h" className="mb-3 text-xl">Commission payment history</h2>
          {payments.length ? <ul className="divide-y divide-line text-sm">{payments.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 py-3" data-testid="my-payment">
              <span><span className="font-semibold">{rwf(p.amount)}</span> on {date(p.paidOn)} · {PAYMENT_METHOD_LABEL[p.method]}{p.paymentReference ? ` · ${p.paymentReference}` : ""} · {p.reference}<span className="block text-xs muted">For {p.allocations.map((x) => x.commission.reference).join(", ")}</span></span>
              <span className="muted">Balance after: {rwf(p.balanceAfter)}</span>
            </li>))}</ul> : <p className="text-sm muted">No commission payments yet.</p>}
        </section>
      </div>
    );
  }

  // Commission Management (Finance and administrators).
  const consultants = await db.select({ id: s.users.id, name: s.users.name, employeeNumber: s.users.employeeNumber, active: s.users.active }).from(s.users).where(eq(s.users.role, "CONSULTANT")).orderBy(desc(s.users.active), asc(s.users.name));
  const kf = consultants.find((k) => k.id === sp.consultant);
  const st = sp.status && STATUS_LABEL[sp.status] ? sp.status : "";
  const q = (sp.q ?? "").trim().slice(0, 80);
  const qIds = q ? db.select({ id: s.commissions.id }).from(s.commissions).leftJoin(s.users, eq(s.users.id, s.commissions.clientId)).leftJoin(s.applications, eq(s.applications.id, s.commissions.applicationId))
    .where(or(ilike(s.users.name, `%${q}%`), ilike(s.applications.reference, `%${q}%`), ilike(s.commissions.reference, `%${q}%`))) : null;
  const where = and(kf ? eq(s.commissions.consultantId, kf.id) : undefined, st ? eq(s.commissions.status, st) : undefined, qIds ? inArray(s.commissions.id, qIds) : undefined);
  const [rows, allRecs, allPays, pending, earned] = await Promise.all([
    loadRecords(where),
    db.select({ consultantId: s.commissions.consultantId, kind: s.commissions.kind, status: s.commissions.status, amount: s.commissions.amount, paidAmount: s.commissions.paidAmount }).from(s.commissions),
    db.query.commissionPayments.findMany({ orderBy: [desc(s.commissionPayments.paidOn), desc(s.commissionPayments.createdAt)], limit: 200, with: { consultant: { columns: { name: true, employeeNumber: true } }, recordedBy: { columns: { name: true } }, allocations: { with: { commission: { columns: { reference: true } } } } } }),
    loadRecords(eq(s.commissions.status, "PENDING")),
    loadRecords(eq(s.commissions.status, "EARNED")),
  ]);
  const total = summarize(allRecs, allPays);
  const per = consultants.map((k) => ({ ...k, a: summarize(allRecs.filter((r) => r.consultantId === k.id), allPays.filter((p) => p.consultantId === k.id)) })).filter((k) => k.active || k.a.outstanding || k.a.earned);
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-[clamp(26px,3vw,36px)]">Commission Management</h1>
          <p className="mt-1 max-w-3xl text-sm muted">A commission is generated once per application, for the consultant who served the client, when Finance approves the payment that settles the client&apos;s initial instalment (not when an invoice is issued or a payment is only submitted). It is earned at once and booked as owed; approve it for payment, then record payments. A refunded or reversed initial payment is handled by reversing the commission below.</p></div>
        <Link href="/staff/commissions/report" className="btn-ghost btn-sm">Commission reports</Link>
      </div>
      <SectionNotices user={me} sections={["commissions"]} path="/staff/commissions" limit={5} />
      <Summary a={total} testid="all-summary" />

      <section className="card p-5" aria-labelledby="rate-h">
        <h2 id="rate-h" className="text-xl">Commission configuration</h2>
        <p className="mt-1 text-sm">Standard commission per client, generated when the initial payment is approved: <strong data-testid="commission-rate">{rwf(String(rate.amount))}</strong>. Later instalments: <strong data-testid="commission-every">{rate.everyInstalment ? "also earn a commission" : "no commission"}</strong>. A change applies to payments approved afterwards; existing records keep their amount.</p>
        <ActionForm action={setCommissionRate} submit="Save commission amount" className="mt-3 flex flex-wrap items-end gap-2" buttonClass="btn-primary btn-sm">
          <div><label className="label" htmlFor="rate">Amount (RWF)</label><input id="rate" name="amount" inputMode="numeric" className="input w-40" defaultValue={rate.amount} required /></div>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" name="everyInstalment" defaultChecked={!!rate.everyInstalment} className="size-4 accent-brand" /> Also pay a commission on each later instalment</label>
        </ActionForm>
      </section>

      <section className="card p-5" aria-labelledby="pv-h">
        <h2 id="pv-h" className="text-xl">Pending approval ({pending.length})</h2>
        <p className="mt-1 text-sm muted">Records created before the initial-payment rule (on service completion). Check them, then verify: the commission is earned.</p>
        {pending.length ? <ActionForm action={verifyCommissions} submit="Verify selected" className="mt-3 grid gap-3" buttonClass="btn-primary btn-sm justify-self-start"><Records rows={pending} manage select /></ActionForm> : <p className="mt-2 text-sm muted">Nothing to verify.</p>}
      </section>

      <section className="card p-5" aria-labelledby="ap-h">
        <h2 id="ap-h" className="text-xl">Earned, to approve for payment ({earned.length})</h2>
        {earned.length ? <ActionForm action={approveCommissions} submit="Approve selected for payment" className="mt-3 grid gap-3" buttonClass="btn-primary btn-sm justify-self-start"><Records rows={earned} manage select /></ActionForm> : <p className="mt-2 text-sm muted">Nothing to approve.</p>}
      </section>

      <section className="card p-5" aria-labelledby="bal-h">
        <h2 id="bal-h" className="text-xl">Consultant balances and payments</h2>
        <div className="mt-3 grid gap-3">{per.map((k) => (
          <article key={k.id} className="rounded-xl border border-line p-4" data-testid="consultant-balance" data-consultant={k.name}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">{k.name} <span className="font-mono text-xs muted">{k.employeeNumber}</span>{!k.active && <span className="ml-2 text-xs muted">(former consultant)</span>}</p>
              <p className="text-sm">Earned {rc(k.a.earned + k.a.adjustments)} · Paid {rc(k.a.paid)} · <strong>Outstanding <span data-testid="balance-outstanding">{rc(k.a.outstanding)}</span></strong> · Ready to pay <span data-testid="balance-payable">{rc(k.a.payable)}</span>{k.a.pending ? ` · Pending ${rc(k.a.pending)}` : ""}</p>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link className="btn-ghost btn-sm" href={`/staff/commissions?consultant=${k.id}`}>View records</Link>
            </div>
            {k.a.payable > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-sm font-semibold text-brand">Record a commission payment to {k.name}</summary>
                <ActionForm action={recordCommissionPayment} submit="Record commission payment" className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <input type="hidden" name="consultantId" value={k.id} />
                  <div><label className="label" htmlFor={`pa-${k.id}`}>Amount (RWF)</label><input id={`pa-${k.id}`} name="amount" inputMode="decimal" className="input" defaultValue={fromC(k.a.payable)} required /><p className="mt-1 text-xs muted">Up to {rc(k.a.payable)}. Less is a partial payment.</p></div>
                  <div><label className="label" htmlFor={`pm-${k.id}`}>Paid by</label><select id={`pm-${k.id}`} name="method" className="input" defaultValue="MOBILE_MONEY"><option value="MOBILE_MONEY">Mobile money</option><option value="BANK_TRANSFER">Bank transfer</option><option value="CASH">Cash</option></select></div>
                  <div><label className="label" htmlFor={`pr-${k.id}`}>Payment reference</label><input id={`pr-${k.id}`} name="paymentReference" className="input" maxLength={80} /></div>
                  <div><label className="label" htmlFor={`pd-${k.id}`}>Payment date</label><input id={`pd-${k.id}`} name="paidOn" type="date" className="input" required /></div>
                  <div className="sm:col-span-2 lg:col-span-4"><label className="label" htmlFor={`pn-${k.id}`}>Note or commission period (optional)</label><input id={`pn-${k.id}`} name="note" className="input" maxLength={500} /></div>
                </ActionForm>
              </details>
            )}
            <details className="mt-2">
              <summary className="cursor-pointer text-sm font-semibold text-brand">Add an adjustment for {k.name}</summary>
              <ActionForm action={addAdjustment} submit="Record adjustment" className="mt-3 grid gap-3 sm:grid-cols-3">
                <input type="hidden" name="consultantId" value={k.id} />
                <div><label className="label" htmlFor={`ad-${k.id}`}>Add or deduct</label><select id={`ad-${k.id}`} name="direction" className="input"><option value="add">Add (+)</option><option value="deduct">Deduct (−)</option></select></div>
                <div><label className="label" htmlFor={`aa-${k.id}`}>Amount (RWF)</label><input id={`aa-${k.id}`} name="amount" inputMode="decimal" className="input" required /></div>
                <div><label className="label" htmlFor={`ar-${k.id}`}>Reason</label><input id={`ar-${k.id}`} name="reason" className="input" required maxLength={500} /></div>
              </ActionForm>
            </details>
          </article>
        ))}</div>
      </section>

      <section className="card p-5" aria-labelledby="all-h">
        <h2 id="all-h" className="text-xl">All commission records</h2>
        <form className="mt-3 flex flex-wrap items-end gap-2" role="search">
          <div><label className="label" htmlFor="f-k">Consultant</label><select id="f-k" name="consultant" defaultValue={kf?.id ?? ""} className="input"><option value="">All consultants</option>{consultants.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></div>
          <div><label className="label" htmlFor="f-s">Status</label><select id="f-s" name="status" defaultValue={st} className="input"><option value="">Any status</option>{Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          <div><label className="label" htmlFor="f-q">Client name or reference</label><input id="f-q" name="q" defaultValue={q} className="input" /></div>
          <button className="btn-ghost btn-sm">Filter</button>
        </form>
        <div className="mt-3"><Records rows={rows} manage /></div>
        {rows.some((r) => r.kind !== "ADJUSTMENT" && Number(r.paidAmount) === 0 && !["CANCELLED", "REVERSED", "PAID"].includes(r.status)) && (
          <details className="mt-3 rounded-xl bg-mist p-3">
            <summary className="cursor-pointer text-sm font-semibold text-brand">Correct or cancel an unpaid record</summary>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              <ActionForm action={correctCommission} submit="Save correction" className="grid gap-2">
                <div><label className="label" htmlFor="cc-id">Record</label><select id="cc-id" name="id" className="input" required>{rows.filter((r) => r.kind !== "ADJUSTMENT" && Number(r.paidAmount) === 0 && !["CANCELLED", "REVERSED", "PAID"].includes(r.status)).map((r) => <option key={r.id} value={r.id}>{r.reference} · {r.consultant.name} · {r.application?.reference}</option>)}</select></div>
                <div><label className="label" htmlFor="cc-a">Corrected amount (RWF, optional)</label><input id="cc-a" name="amount" inputMode="decimal" className="input" /></div>
                <div><label className="label" htmlFor="cc-k">Credit to consultant (optional)</label><select id="cc-k" name="consultantId" className="input" defaultValue=""><option value="">Keep the same consultant</option>{consultants.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></div>
                <div><label className="label" htmlFor="cc-r">Reason</label><input id="cc-r" name="reason" className="input" required maxLength={500} /></div>
              </ActionForm>
              <ActionForm action={cancelCommission} submit="Cancel commission" className="grid gap-2" buttonClass="btn-sm btn border border-red-300 bg-white text-red-700 hover:bg-red-50 justify-self-start">
                <div><label className="label" htmlFor="cx-id">Record</label><select id="cx-id" name="id" className="input" required>{rows.filter((r) => Number(r.paidAmount) === 0 && r.status !== "CANCELLED" && r.status !== "REVERSED").map((r) => <option key={r.id} value={r.id}>{r.reference} · {r.consultant.name}{r.application ? ` · ${r.application.reference}` : ""}</option>)}</select></div>
                <div><label className="label" htmlFor="cx-r">Reason</label><input id="cx-r" name="reason" className="input" required maxLength={500} /></div>
              </ActionForm>
            </div>
          </details>
        )}
      </section>

      {(() => {
        const can = rows.filter((r) => r.kind !== "ADJUSTMENT" && r.status !== "CANCELLED" && r.status !== "REVERSED" && r.status !== "PENDING" && r.consultantId !== me.id);
        return can.length ? (
          <section className="card p-5" aria-labelledby="rv-h">
            <h2 id="rv-h" className="text-xl">Reverse a commission</h2>
            <p className="mt-1 text-sm muted">When the initial payment that earned a commission is refunded or reversed. The unpaid part stops being owed; any part already paid becomes a deduction from the consultant&apos;s next commissions. Recorded in the audit trail and the books.</p>
            <ActionForm action={reverseCommission} submit="Reverse commission" className="mt-3 grid gap-2 sm:grid-cols-2" buttonClass="btn-sm btn border border-red-300 bg-white text-red-700 hover:bg-red-50 justify-self-start">
              <div><label className="label" htmlFor="rv-id">Commission</label><select id="rv-id" name="id" className="input" required>{can.map((r) => <option key={r.id} value={r.id}>{r.reference} · {r.consultant.name}{r.application ? ` · ${r.application.reference}` : ""} · {rwf(r.amount)}{Number(r.paidAmount) ? ` (paid ${rwf(r.paidAmount)})` : ""}</option>)}</select></div>
              <div><label className="label" htmlFor="rv-r">Reason</label><input id="rv-r" name="reason" className="input" required maxLength={500} placeholder="e.g. initial payment refunded (RF-…)" /></div>
            </ActionForm>
          </section>
        ) : null;
      })()}

      <section id="payments" className="card p-5" aria-labelledby="cp-h">
        <h2 id="cp-h" className="text-xl">Commission payments</h2>
        {allPays.length ? <ul className="mt-3 divide-y divide-line text-sm">{allPays.map((p) => (
          <li key={p.id} className="flex flex-wrap justify-between gap-2 py-3" data-testid="commission-payment">
            <span><span className="font-semibold">{rwf(p.amount)}</span> to {p.consultant.name} <span className="font-mono text-xs muted">{p.consultant.employeeNumber}</span> on {date(p.paidOn)} · {PAYMENT_METHOD_LABEL[p.method]}{p.paymentReference ? ` · ${p.paymentReference}` : ""} · {p.reference}<span className="block text-xs muted">For {p.allocations.map((x) => x.commission.reference).join(", ")} · recorded by {p.recordedBy.name}{p.note ? ` · ${p.note}` : ""}</span></span>
            <span className="muted">Balance after: {rwf(p.balanceAfter)}</span>
          </li>))}</ul> : <p className="mt-2 text-sm muted">No commission payments yet.</p>}
      </section>
    </div>
  );
}


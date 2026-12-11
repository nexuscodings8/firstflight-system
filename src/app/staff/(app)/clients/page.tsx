import Link from "next/link";
import { and, desc, eq, like, inArray, or, type SQL } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { accessOf } from "@/lib/activation";
import { PORTAL_STATUS_LABEL, PORTAL_STATUS_TONE, canResend, type PortalStatus } from "@/lib/activation-status";
import { dateTime } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { resendActivation } from "./actions";

export const metadata = { title: "Client portal access" };
const FILTERS: [string, string][] = [["", "All clients"], ["pending", "Not activated yet"], ["EMAIL_FAILED", "Email failed"], ["EXPIRED", "Link expired"], ["AWAITING", "Awaiting password"], ["ACTIVATED", "Activated"]];

export default async function ClientsAccess({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const me = await requireUser(["ADMIN", "CONSULTANT"], "/staff/clients");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().slice(0, 80), want = sp.status ?? "";
  const w: SQL[] = [eq(s.users.role, "CLIENT")];
  if (me.role === "CONSULTANT") w.push(inArray(s.users.id, db.select({ id: s.applications.clientId }).from(s.applications).where(eq(s.applications.consultantId, me.id))));
  if (q) w.push(or(like(s.users.name, `%${q}%`), like(s.users.email, `%${q}%`), like(s.users.phone, `%${q}%`))!);
  const clients = await db.query.users.findMany({ where: and(...w), orderBy: [desc(s.users.createdAt)], limit: 300, columns: { id: true, name: true, email: true, phone: true, createdAt: true, activatedAt: true },
    with: { applications: { columns: { id: true, reference: true, origin: true }, orderBy: [desc(s.applications.createdAt)] } } });
  const access = await accessOf(clients.map((c) => c.id));
  const rows = clients.map((c) => ({ c, a: access.get(c.id)! })).filter(({ a }) => !want || (want === "pending" ? a.status !== "ACTIVATED" : a.status === want));
  const count = (st: PortalStatus) => clients.filter((c) => access.get(c.id)?.status === st).length;
  return (
    <div className="grid gap-5">
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Client portal access</h1><p className="mt-1 max-w-3xl text-sm muted">Clients registered by staff get an activation email to create their own password. Follow who has activated their account, and resend the email if it failed or the link expired.</p></div>
      <ul className="grid gap-2 sm:grid-cols-4" data-testid="access-counts">{(["AWAITING", "EMAIL_FAILED", "EXPIRED", "ACTIVATED"] as const).map((st) => <li key={st} className="rounded-xl bg-white p-3 text-sm shadow-sm"><span className="muted">{PORTAL_STATUS_LABEL[st]}</span><strong className="block font-display text-2xl">{count(st)}</strong></li>)}</ul>
      <form className="flex flex-wrap items-end gap-2" method="get">
        <div className="min-w-64 flex-1"><label className="label" htmlFor="ca-q">Search clients</label><input id="ca-q" name="q" defaultValue={q} className="input" placeholder="Name, email or phone" /></div>
        <div><label className="label" htmlFor="ca-s">Portal access</label><select id="ca-s" name="status" defaultValue={want} className="input">{FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <button className="btn-primary btn-sm">Show</button>
      </form>
      <div className="card overflow-x-auto p-4"><table className="w-full min-w-[860px] text-sm">
        <thead className="text-left text-xs uppercase tracking-wide muted"><tr><th className="py-2 pr-3">Client</th><th className="py-2 pr-3">Applications</th><th className="py-2 pr-3">Portal access</th><th className="py-2 pr-3">Last activation email</th><th className="py-2" /></tr></thead>
        <tbody className="divide-y divide-line">{rows.map(({ c, a }) => (
          <tr key={c.id} data-testid="client-access" data-email={c.email}>
            <td className="py-2 pr-3"><strong>{c.name}</strong><span className="block text-xs muted">{c.email} · {c.phone}</span><span className="block text-xs muted">Registered {dateTime(c.createdAt)}</span></td>
            <td className="py-2 pr-3">{c.applications.map((x) => <Link key={x.id} href={`/staff/applications/${x.id}`} className="mr-2 font-mono text-xs text-brand underline">{x.reference}{x.origin === "EXISTING" ? " (existing)" : ""}</Link>)}
              {c.applications.length === 0 && <Link data-testid="open-application" href={`/staff/clients/new?${new URLSearchParams({ name: c.name, email: c.email, phone: c.phone ?? "", add: "1" })}`} className="text-xs font-semibold text-brand underline">No application yet: open one</Link>}</td>
            <td className="py-2 pr-3"><span className={`badge ${PORTAL_STATUS_TONE[a.status]}`}>{PORTAL_STATUS_LABEL[a.status]}</span>{a.status === "ACTIVATED" && c.activatedAt && <span className="block text-xs muted">{dateTime(c.activatedAt)}</span>}</td>
            <td className="py-2 pr-3 text-xs">{a.latest ? <>{dateTime(a.latest.emailedAt ?? a.latest.createdAt)} · {(a.latest.emailStatus ?? "not sent").toLowerCase()}{a.latest.emailError ? <span className="block text-red-700">{a.latest.emailError}</span> : null}<span className="block muted">expires {dateTime(a.latest.expiresAt)}</span></> : <span className="muted">-</span>}</td>
            <td className="py-2">{canResend(a.status) && <ActionForm action={resendActivation} submit={a.latest ? "Resend activation email" : "Send activation email"} buttonClass="btn-ghost btn-sm"><input type="hidden" name="userId" value={c.id} /></ActionForm>}</td>
          </tr>))}</tbody></table>
        {!rows.length && <p className="p-2 text-sm muted">No clients match.</p>}
      </div>
    </div>
  );
}

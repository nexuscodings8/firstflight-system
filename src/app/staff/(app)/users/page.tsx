import Link from "next/link";
import { and, asc, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { date, label } from "@/lib/format";
import type { Role } from "@/lib/permissions";
import { UserActionForm } from "@/components/user-action-form";
import { changeRole, createStaff, deleteAccount, resendInvite, resetPassword, setActive } from "./actions";
import { INVITE_STATUS_LABEL, INVITE_STATUS_TONE, staffInviteStatus, type TokenInfo } from "@/lib/activation-status";

export const metadata = { title: "Users" };
const ROLES: Role[] = ["ADMIN", "CONSULTANT", "FINANCE", "CONTENT_MANAGER", "CLIENT"];

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ role?: string; q?: string; deleted?: string }> }) {
  const me = await requireUser(["ADMIN"], "/staff/users");
  const { role: r, q: rawQ, deleted } = await searchParams;
  const q = (rawQ ?? "").trim().slice(0, 80);
  const role = ROLES.includes(r as Role) ? (r as Role) : undefined;
  const users = await db.select({ id: s.users.id, name: s.users.name, email: s.users.email, phone: s.users.phone, role: s.users.role, active: s.users.active, mustChangePassword: s.users.mustChangePassword, activatedAt: s.users.activatedAt, employeeNumber: s.users.employeeNumber, createdAt: s.users.createdAt })
    .from(s.users).where(and(role ? eq(s.users.role, role) : undefined, q ? or(like(s.users.employeeNumber, `%${q}%`), like(s.users.name, `%${q}%`), like(s.users.email, `%${q}%`)) : undefined)).orderBy(desc(s.users.active), sql`${s.users.role} = 'CLIENT'`, asc(s.users.role), asc(s.users.name)).limit(500);
  // Latest invitation of each staff member (delivery status, expiry).
  const staffIds = users.filter((u) => u.role !== "CLIENT").map((u) => u.id);
  const tokens = staffIds.length ? await db.select().from(s.accountTokens).where(and(inArray(s.accountTokens.userId, staffIds), eq(s.accountTokens.purpose, "ACTIVATE"))).orderBy(desc(s.accountTokens.createdAt)) : [];
  const latest = new Map<string, TokenInfo>();
  for (const t of tokens) if (!latest.has(t.userId)) latest.set(t.userId, t);
  return (
    <div className="grid gap-6">
      <h1 className="text-[clamp(26px,3vw,36px)]">Users</h1>
      {deleted && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">The account {deleted.slice(0, 120)} was permanently deleted. Its activity history is kept.</p>}
      <section className="card p-5">
        <h2 className="text-xl">Add a staff member</h2>
        <p className="mt-1 text-sm muted">They receive a welcome email with their employee number, role and a secure single-use link to create their own password. No password is shown or emailed. Clients create their own accounts on the website.</p>
        <UserActionForm action={createStaff} submit="Create account" className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div><label className="label" htmlFor="nu-name">Full name</label><input id="nu-name" name="name" className="input" required maxLength={120} /></div>
          <div><label className="label" htmlFor="nu-email">Email</label><input id="nu-email" name="email" type="email" className="input" required /></div>
          <div><label className="label" htmlFor="nu-phone">Phone (optional)</label><input id="nu-phone" name="phone" className="input" maxLength={30} /></div>
          <div><label className="label" htmlFor="nu-role">Role</label><select id="nu-role" name="role" className="input" required defaultValue="CONSULTANT">{ROLES.filter((x) => x !== "CLIENT").map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></div>
        </UserActionForm>
      </section>
      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl">All accounts</h2>
          <nav aria-label="Filter by role" className="flex flex-wrap gap-1 text-sm"><Link href="/staff/users" aria-current={!role ? "page" : undefined} className={`rounded-lg px-3 py-1.5 font-medium ${!role ? "bg-brand text-white" : "hover:bg-mist"}`}>All</Link>{ROLES.map((x) => <Link key={x} href={`/staff/users?role=${x}`} aria-current={role === x ? "page" : undefined} className={`rounded-lg px-3 py-1.5 font-medium ${role === x ? "bg-brand text-white" : "hover:bg-mist"}`}>{label(x)}</Link>)}</nav>
        </div>
        <form className="mt-3 flex flex-wrap gap-2" role="search">
          {role && <input type="hidden" name="role" value={role} />}
          <label className="sr-only" htmlFor="u-q">Search by employee number or name</label>
          <input id="u-q" name="q" defaultValue={q} className="input max-w-sm" placeholder="FF-EMP-0001, a name or an e-mail address" />
          <button className="btn-ghost btn-sm">Search</button>
        </form>
        <ul className="mt-3 divide-y divide-line">
          {users.map((u) => (
            <li key={u.id} className={`py-4 ${u.active ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-semibold">{u.name}{u.employeeNumber && <span className="ml-2 font-mono text-sm text-brand" data-testid="employee-number">{u.employeeNumber}</span>}{u.id === me.id && <span className="ml-2 text-xs font-normal muted">(you)</span>}</p><p className="text-sm muted">{u.email}{u.phone ? ` · ${u.phone}` : ""} · since {date(u.createdAt)}</p></div>
                <div className="flex flex-wrap gap-1.5"><span className="badge bg-mist text-brand">{label(u.role)}</span>{!u.active && <span className="badge bg-red-50 text-red-700">Deactivated</span>}{u.role !== "CLIENT" && (() => { const st = staffInviteStatus(u.activatedAt, u.mustChangePassword, latest.get(u.id) ?? null); return st === "ACTIVE" ? null : <span className={`badge ${INVITE_STATUS_TONE[st]}`} data-testid="invite-status">{INVITE_STATUS_LABEL[st]}</span>; })()}{u.role === "CLIENT" && u.mustChangePassword && <span className="badge bg-gold/25 text-ink">Must change password</span>}{u.email.endsWith("@firstflight.test") && <span className="badge bg-slate-100 text-slate-600">Demo account</span>}</div>
              </div>
              {u.role !== "CLIENT" && u.id !== me.id && (() => {
                const l = latest.get(u.id) ?? null, st = staffInviteStatus(u.activatedAt, u.mustChangePassword, l);
                if (st === "ACTIVE") return null;
                return (
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                    {l && <span className="muted">{l.emailedAt ? `Last invitation ${date(l.emailedAt)}, valid until ${date(l.expiresAt)}` : "Invitation not sent yet"}{l.emailError ? ` · ${l.emailError}` : ""}</span>}
                    <UserActionForm action={resendInvite} submit={l ? "Resend invitation" : "Send invitation email"} className="flex flex-wrap items-center gap-2" buttonClass="btn-ghost btn-sm"><input type="hidden" name="userId" value={u.id} /></UserActionForm>
                  </div>
                );
              })()}
              {u.id !== me.id && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm font-semibold text-brand">Manage {u.name}</summary>
                  <div className="mt-3 grid gap-4 rounded-xl bg-mist p-3 lg:grid-cols-3">
                    <UserActionForm action={changeRole} submit="Change role" resetOnSuccess={false} className="flex flex-wrap items-end gap-2" buttonClass="btn-ghost btn-sm">
                      <input type="hidden" name="userId" value={u.id} />
                      <div><label className="label" htmlFor={`ro-${u.id}`}>Role</label><select id={`ro-${u.id}`} name="role" defaultValue={u.role} className="input min-h-9 py-1 text-sm">{ROLES.map((x) => <option key={x} value={x}>{label(x)}</option>)}</select></div>
                    </UserActionForm>
                    <UserActionForm action={resetPassword} submit="Send password reset link" className="flex flex-wrap items-end gap-2" buttonClass="btn-ghost btn-sm"><input type="hidden" name="userId" value={u.id} /></UserActionForm>
                    <UserActionForm action={setActive} submit={u.active ? "Deactivate account" : "Reactivate account"} className="flex flex-wrap items-end gap-2" buttonClass={u.active ? "btn-sm btn border border-red-300 bg-white text-red-700 hover:bg-red-50" : "btn-primary btn-sm"}>
                      <input type="hidden" name="userId" value={u.id} /><input type="hidden" name="active" value={u.active ? "false" : "true"} />
                    </UserActionForm>
                  </div>
                  <details className="mt-3 rounded-xl border border-red-200 bg-red-50/40 p-3" data-testid="delete-account">
                    <summary className="cursor-pointer text-sm font-semibold text-red-700">Delete this account permanently</summary>
                    <p className="mt-2 text-sm">Only for an account that should never have existed: a duplicate, a spam sign-up, or a staff account created by mistake. Accounts with applications, payments, contracts or other records can&apos;t be deleted (deactivate them instead). This can&apos;t be undone.</p>
                    <UserActionForm action={deleteAccount} submit="Delete permanently" className="mt-2 flex flex-wrap items-end gap-2" buttonClass="btn-sm btn border border-red-300 bg-white text-red-700 hover:bg-red-50">
                      <input type="hidden" name="userId" value={u.id} />
                      <div><label className="label" htmlFor={`del-${u.id}`}>Type {u.email} to confirm</label><input id={`del-${u.id}`} name="confirm" className="input min-h-9 py-1 text-sm" required autoComplete="off" /></div>
                    </UserActionForm>
                  </details>
                </details>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

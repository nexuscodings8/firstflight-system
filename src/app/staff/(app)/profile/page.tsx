import { requireUser } from "@/lib/auth";
import { label } from "@/lib/format";
import { PasswordForm } from "@/components/password-form";
import Link from "next/link";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getOfficeSafe } from "@/lib/settings";
import { EmployeeCard } from "@/components/employee-card";

export const metadata = { title: "Profile and password" };

export default async function StaffProfile() {
  const me = await requireUser(["ADMIN", "CONSULTANT", "FINANCE", "CONTENT_MANAGER"], "/staff/profile");
  return (
    <div className="grid max-w-3xl gap-5">
      <h1 className="text-[clamp(26px,3vw,36px)]">Profile and password</h1>
      <section className="card p-6">
        <p className="mb-4 rounded-xl border-2 border-gold bg-gold/10 p-3 text-lg" data-testid="profile-employee-number"><span className="font-semibold">Employee Number:</span> <span className="font-mono font-bold text-brand">{me.employeeNumber ?? "not assigned"}</span></p>
        <dl className="grid gap-3 sm:grid-cols-3">{[["Name", me.name], ["Email", me.email], ["Role", label(me.role)]].map(([k, v]) => <div key={k} className="rounded-xl bg-mist p-3"><dt className="text-xs muted">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
        <p className="mt-3 text-sm muted">An administrator can change your name, email or role under Staff and roles. Your employee number never changes.</p>
      </section>
      {await (async () => {
        const [row] = await db.select({ u: s.users, card: s.employeeCards }).from(s.users).innerJoin(s.employeeCards, eq(s.employeeCards.userId, s.users.id)).where(eq(s.users.id, me.id));
        return row ? (
          <section className="card p-6" aria-labelledby="card-h">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="card-h" className="text-xl">My employee card</h2><Link className="btn-ghost btn-sm" href={`/staff/cards/print?ids=${me.id}`}>Print my card</Link></div>
            <p className="mb-3 text-sm muted">Only an administrator can change the details on your card.</p>
            <EmployeeCard u={row.u} card={row.card} office={await getOfficeSafe()} />
          </section>) : null;
      })()}
      <section className="card p-6"><h2 className="mb-4 text-xl">Change password</h2><PasswordForm home="/staff" /></section>
    </div>
  );
}

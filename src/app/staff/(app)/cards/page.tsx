import Link from "next/link";
import { and, asc, eq, ilike, ne, or } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { getOfficeSafe } from "@/lib/settings";
import { label } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { EmployeeCard } from "@/components/employee-card";
import { reissueCard, updateCardDetails } from "./actions";

export const metadata = { title: "Employee ID cards" };
const ymd = (d: Date | null) => (d ? new Date(+d + 2 * 3_600_000).toISOString().slice(0, 10) : "");

export default async function CardsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireUser(["ADMIN"], "/staff/cards");
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const [office, rows] = await Promise.all([
    getOfficeSafe(),
    db.select({ u: s.users, card: s.employeeCards }).from(s.users).innerJoin(s.employeeCards, eq(s.employeeCards.userId, s.users.id))
      .where(and(ne(s.users.role, "CLIENT"), q ? or(ilike(s.users.name, `%${q}%`), ilike(s.users.employeeNumber, `%${q}%`), ilike(s.users.email, `%${q}%`)) : undefined)).orderBy(asc(s.users.employeeNumber)),
  ]);
  return (
    <div className="grid gap-5">
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Employee ID cards</h1><p className="mt-1 max-w-3xl text-sm muted">Every staff and admin account has a card, created with the account. It shows the live profile: change the photo, job title, department or joining date here and the card follows. The employee number can&apos;t be changed. Cards print at the standard ID size (85.6 × 54 mm).</p></div>
      <form className="no-print card flex flex-wrap items-end gap-2 p-4" role="search">
        <div><label className="label" htmlFor="c-q">Search by employee number or name</label><input id="c-q" name="q" defaultValue={q} className="input" placeholder="FF-EMP-0001" /></div>
        <button className="btn-ghost btn-sm">Search</button>
      </form>
      <form action="/staff/cards/print" className="no-print card flex flex-wrap items-center justify-between gap-3 p-4" id="print-many">
        <p className="text-sm">Tick the cards to print together, or print all {rows.length} shown.</p>
        <div className="flex gap-2"><button className="btn-primary btn-sm">Print selected cards</button><Link className="btn-ghost btn-sm" href={`/staff/cards/print?ids=${rows.map((r) => r.u.id).join(",")}`}>Print all shown</Link></div>
      </form>
      <div className="grid gap-4">{rows.map(({ u, card }) => (
        <article key={u.id} className="card grid gap-4 p-5 xl:grid-cols-[auto_1fr]" data-testid="card-admin" data-employee={u.employeeNumber ?? ""}>
          <div>
            <label className="no-print mb-2 flex items-center gap-2 text-sm font-semibold"><input type="checkbox" name="ids" value={u.id} form="print-many" className="size-4 accent-brand" /> Select {u.name} · {label(u.role)}</label>
            <EmployeeCard u={u} card={card} office={office} />
          </div>
          <div className="no-print grid content-start gap-3">
            <ActionForm action={updateCardDetails} submit="Save card details" resetOnSuccess={false} className="grid gap-2 sm:grid-cols-2">
              <input type="hidden" name="userId" value={u.id} />
              <div><label className="label" htmlFor={`jt-${u.id}`}>Job title</label><input id={`jt-${u.id}`} name="jobTitle" defaultValue={u.jobTitle ?? ""} className="input" maxLength={120} placeholder={label(u.role)} /></div>
              <div><label className="label" htmlFor={`dp-${u.id}`}>Department</label><input id={`dp-${u.id}`} name="department" defaultValue={u.department ?? ""} className="input" maxLength={120} /></div>
              <div><label className="label" htmlFor={`jo-${u.id}`}>Joining date</label><input id={`jo-${u.id}`} name="joinedOn" type="date" defaultValue={ymd(u.joinedOn)} className="input" /></div>
              <div><label className="label" htmlFor={`ph-${u.id}`}>Photo (JPG or PNG)</label><input id={`ph-${u.id}`} name="photo" type="file" accept="image/jpeg,image/png" className="input" /></div>
            </ActionForm>
            <div className="flex flex-wrap gap-2">
              <Link className="btn-primary btn-sm" href={`/staff/cards/print?ids=${u.id}`}>Print this card</Link>
              <ActionForm action={reissueCard} submit="Reissue card" className="grid" buttonClass="btn-ghost btn-sm"><input type="hidden" name="userId" value={u.id} /></ActionForm>
            </div>
          </div>
        </article>))}
        {!rows.length && <p className="card p-5 text-sm muted">No staff match.</p>}
      </div>
    </div>
  );
}

import { and, eq, inArray, ne } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { getOfficeSafe } from "@/lib/settings";
import { logActivity } from "@/lib/activity";
import { EmployeeCard } from "@/components/employee-card";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Print employee cards" };

// Print sheet: administrators print any cards; any staff member can print only their own.
export default async function PrintCards({ searchParams }: { searchParams: Promise<{ ids?: string | string[] }> }) {
  const me = await requireUser(["ADMIN", "CONSULTANT", "FINANCE", "CONTENT_MANAGER"], "/staff/cards");
  const raw = (await searchParams).ids;
  const ids = [...new Set((Array.isArray(raw) ? raw : (raw ?? "").split(",")).map((x) => x.trim()).filter(Boolean))].slice(0, 100);
  const allowed = me.role === "ADMIN" ? ids : ids.filter((x) => x === me.id);
  const [office, rows] = await Promise.all([getOfficeSafe(), allowed.length ? db.select({ u: s.users, card: s.employeeCards }).from(s.users).innerJoin(s.employeeCards, eq(s.employeeCards.userId, s.users.id)).where(and(inArray(s.users.id, allowed), ne(s.users.role, "CLIENT"))) : []]);
  if (rows.length) await logActivity(db, { actorId: me.id, action: "employee_card.printed", entityType: "user", entityId: rows[0].u.id, summary: `${me.name} opened ${rows.length} employee card${rows.length === 1 ? "" : "s"} for printing: ${rows.map((r) => r.u.employeeNumber).join(", ")}` });
  return (
    <div className="grid gap-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl">Print {rows.length} employee card{rows.length === 1 ? "" : "s"}</h1><PrintButton label="Print cards" /></div>
      <p className="no-print text-sm muted">Print at 100% scale (no &quot;fit to page&quot;) so each card is 85.6 × 54 mm. Cut along the card edges; fold or laminate front and back together.</p>
      <div className="grid gap-[6mm] print:block">{rows.map((r) => <div key={r.u.id} className="break-inside-avoid print:mb-[6mm]"><EmployeeCard u={r.u} card={r.card} office={office} /></div>)}</div>
      {!rows.length && <p className="card p-5 text-sm muted">No card to print. Choose cards from Employee ID cards.</p>}
    </div>
  );
}

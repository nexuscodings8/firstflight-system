/* eslint-disable @next/next/no-img-element */
// An employee ID card at the standard ID-1 size (85.6 × 54 mm), front and back, from the live staff profile.
import { COMPANY } from "@/lib/company";
import { date, label } from "@/lib/format";

export type CardUser = { id: string; name: string; email: string; phone: string | null; role: string; active: boolean; employeeNumber: string | null; jobTitle: string | null; department: string | null; joinedOn: Date | null; createdAt: Date; photoKey: string | null };
export type CardInfo = { version: number; issuedAt: Date };
const W = "85.6mm", H = "54mm";

export function EmployeeCard({ u, card, office }: { u: CardUser; card: CardInfo; office: { address: string; phone: string } }) {
  const initials = u.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="employee-card flex flex-wrap gap-3" data-testid="employee-card" data-employee={u.employeeNumber ?? ""}>
      {/* Front */}
      <div style={{ width: W, height: H }} className="relative flex shrink-0 flex-col overflow-hidden rounded-[3mm] border border-line bg-white text-ink shadow-sm print:shadow-none">
        <div className="flex items-center gap-[2mm] bg-[linear-gradient(120deg,var(--color-brand),var(--color-navy))] px-[3mm] py-[1.8mm] text-white">
          <img src="/logo-mark.png" alt="" style={{ width: "7mm", height: "7mm" }} className="rounded-[1mm] bg-white p-[0.4mm]" />
          <div className="leading-tight"><p style={{ fontSize: "3.2mm" }} className="font-display font-extrabold tracking-wide">FIRST FLIGHT</p><p style={{ fontSize: "1.8mm" }} className="uppercase tracking-[.12em] text-white/85">{COMPANY.legalName}</p></div>
          <p style={{ fontSize: "1.9mm" }} className="ml-auto rounded-full bg-gold px-[1.6mm] py-[0.3mm] font-bold text-ink">STAFF ID</p>
        </div>
        <div className="flex flex-1 gap-[3mm] px-[3mm] pt-[2.2mm]">
          {u.photoKey
            ? <img src={`/api/files/staff-photo/${u.id}`} alt={`Photo of ${u.name}`} style={{ width: "19mm", height: "24mm" }} className="rounded-[1mm] border border-line object-cover" />
            : <div style={{ width: "19mm", height: "24mm", fontSize: "7mm" }} className="grid place-items-center rounded-[1mm] bg-mist font-display font-extrabold text-brand" aria-label="No photo yet">{initials}</div>}
          <div className="min-w-0 flex-1" style={{ fontSize: "2.3mm" }}>
            <p style={{ fontSize: "3.4mm" }} className="font-display font-extrabold leading-tight" data-testid="card-name">{u.name}</p>
            <p className="font-semibold text-brand">{u.jobTitle ?? label(u.role)}</p>
            {u.department && <p className="text-muted">{u.department}</p>}
            <p className="mt-[1.2mm]"><span className="text-muted">Employee No. </span><span className="font-mono font-bold" data-testid="card-number">{u.employeeNumber}</span></p>
            <p><span className="text-muted">Joined </span>{date(u.joinedOn ?? u.createdAt)}</p>
            <p><span className="text-muted">Issued </span>{date(card.issuedAt)}{card.version > 1 ? ` · v${card.version}` : ""}</p>
          </div>
        </div>
        <div style={{ fontSize: "2mm" }} className={`px-[3mm] py-[1mm] text-center font-bold uppercase tracking-[.2em] ${u.active ? "bg-emerald-600 text-white" : "bg-red-600 text-white"}`} data-testid="card-status">{u.active ? "Active" : "Inactive"}</div>
      </div>
      {/* Back */}
      <div style={{ width: W, height: H, fontSize: "2.2mm" }} className="flex shrink-0 flex-col justify-between overflow-hidden rounded-[3mm] border border-line bg-white p-[3mm] text-ink shadow-sm print:shadow-none">
        <div>
          <p className="font-semibold">{u.email}</p>
          {u.phone && <p>{u.phone}</p>}
          <p className="mt-[1.5mm] text-muted">This card identifies the holder as an employee of {COMPANY.legalName}. It remains company property and must be returned on request or when employment ends.</p>
        </div>
        <div className="border-t border-line pt-[1.2mm]">
          <p className="text-muted">If found, please return to:</p>
          <p className="font-semibold">{office.address}</p>
          <p>{office.phone} · {COMPANY.email}</p>
        </div>
      </div>
    </div>
  );
}

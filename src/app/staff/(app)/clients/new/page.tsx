import { and, asc, count, desc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { listCountries } from "@/lib/locations";
import { ClientCreateForm } from "@/components/client-create-form";

export const metadata = { title: "Register a client" };

export default async function NewClient({ searchParams }: { searchParams: Promise<{ existing?: string; name?: string; email?: string; phone?: string; add?: string }> }) {
  const me = await requireUser(["CONSULTANT", "ADMIN"], "/staff/clients/new");
  const sp = await searchParams;
  const existingDefault = sp.existing === "1";
  // From the client list: an account that has no application yet (filled in, added to that account).
  const prefill = { name: (sp.name ?? "").slice(0, 120), email: (sp.email ?? "").slice(0, 200), phone: (sp.phone ?? "").slice(0, 30), add: sp.add === "1" };
  const can = (sv: string) => me.role === "ADMIN" || (me.services ?? []).includes(sv);
  const [jobs, programs, visas] = await Promise.all([
    can("WORK") ? db.select({ id: s.jobs.id, t: s.jobs.title, c: s.countries.name, av: s.jobs.availability }).from(s.jobs).innerJoin(s.countries, eq(s.countries.id, s.jobs.countryId)).where(eq(s.jobs.status, "PUBLISHED")).orderBy(asc(s.jobs.title)) : [],
    can("STUDY") ? db.select({ id: s.programs.id, t: s.programs.name, c: s.universities.name, av: s.programs.availability }).from(s.programs).innerJoin(s.universities, eq(s.universities.id, s.programs.universityId)).where(eq(s.programs.status, "PUBLISHED")).orderBy(asc(s.programs.name)) : [],
    can("VISA") ? db.select({ id: s.visaGuidance.id, t: s.visaGuidance.title }).from(s.visaGuidance).where(eq(s.visaGuidance.status, "PUBLISHED")).orderBy(asc(s.visaGuidance.title)) : [],
  ]);
  const open = (av: string) => av === "OPEN" || av === "CLOSING_SOON";
  const allListings = [
    ...jobs.map((j) => ({ value: `job:${j.id}`, label: `${j.t} (${j.c})${open(j.av) ? "" : " (closed)"}`, service: "WORK", open: open(j.av) })),
    ...programs.map((p) => ({ value: `program:${p.id}`, label: `${p.t}, ${p.c}${open(p.av) ? "" : " (closed)"}`, service: "STUDY", open: open(p.av) })),
    ...visas.map((v) => ({ value: `visa:${v.id}`, label: v.t, service: "VISA", open: true })),
  ];
  const listings = allListings.filter((l) => l.open);
  // When there is nothing to choose, say why (instead of an empty list).
  const granted = me.role === "ADMIN" ? ["WORK", "STUDY", "VISA"] : (me.services ?? []).filter((x) => ["WORK", "STUDY", "VISA"].includes(x));
  const n = async (q: Promise<{ n: number }[]>) => Number((await q)[0]?.n ?? 0);
  const unpublished = allListings.length ? 0 : (await Promise.all([
    granted.includes("WORK") ? n(db.select({ n: count() }).from(s.jobs)) : 0,
    granted.includes("STUDY") ? n(db.select({ n: count() }).from(s.programs)) : 0,
    granted.includes("VISA") ? n(db.select({ n: count() }).from(s.visaGuidance)) : 0,
  ])).reduce((a, b) => a + b, 0);
  const why = {
    noService: granted.length === 0,
    services: granted.map((x) => x === "WORK" ? "Work Abroad" : x === "STUDY" ? "Study Abroad" : "Visa Processing"),
    unpublished,
    closedOnly: allListings.length > 0 && listings.length === 0,
    canEditContent: me.role === "ADMIN",
    isAdmin: me.role === "ADMIN",
  };
  const consultants = me.role === "ADMIN" ? await db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(and(eq(s.users.role, "CONSULTANT"), eq(s.users.active, true))).orderBy(asc(s.users.name)) : null;
  const servingConsultants = await db.select({ id: s.users.id, name: s.users.name, active: s.users.active, employeeNumber: s.users.employeeNumber }).from(s.users).where(eq(s.users.role, "CONSULTANT")).orderBy(desc(s.users.active), asc(s.users.name));
  return (
    <div className="grid max-w-3xl gap-5">
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Register a client</h1><p className="mt-1 muted">For clients you meet at the office, or existing clients served manually before the platform (they continue from their real stage, not from the beginning). They get an email with a secure link to choose their own password. {me.role === "CONSULTANT" ? "Clients you register are assigned to you." : ""}</p></div>
      <section className="card p-6"><ClientCreateForm listings={listings} allListings={allListings} countries={listCountries().map((c) => ({ iso: c.iso, name: c.name }))} consultants={consultants} servingConsultants={servingConsultants} meId={me.id} existingDefault={existingDefault} why={why} prefill={prefill} /></section>
    </div>
  );
}

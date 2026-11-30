import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { countryName } from "./locations";
import { canApply } from "@/components/badges";

export type Selection = {
  service: "WORK" | "STUDY" | "VISA";
  title: string;
  details: [string, string][];
  jobId?: string; programId?: string; visaGuidanceId?: string;
  /** Visa applications: the category and destination, with or without published guidance for them. */ visaCategoryId?: string;
  checklist: { label: string; mandatory: boolean }[];
  open: boolean;
  visa?: { nat: string; res: string; dest: string; city: string; purpose: string };
};

const ISO = /^[A-Z]{2}$/;
type Q = Record<string, string | undefined>;

/** Resolves what the client chose from the query string, re-reading published data on the server. */
export async function resolveSelection(q: Q): Promise<Selection | null> {
  if (q.job) {
    const j = await db.query.jobs.findFirst({ where: and(eq(s.jobs.id, q.job), eq(s.jobs.status, "PUBLISHED")), with: { country: true, category: true, requirements: { orderBy: [asc(s.requirementItems.sortOrder)] } } });
    if (!j) return null;
    return { service: "WORK", title: j.title, jobId: j.id, open: canApply(j.availability),
      details: [["Destination", j.country.name], ["Location", j.location], ["Category", j.category.name]],
      checklist: j.requirements.map((r) => ({ label: r.label, mandatory: r.mandatory })) };
  }
  if (q.program) {
    const p = await db.query.programs.findFirst({ where: and(eq(s.programs.id, q.program), eq(s.programs.status, "PUBLISHED")), with: { university: { with: { country: true } }, requirements: { orderBy: [asc(s.requirementItems.sortOrder)] } } });
    if (!p) return null;
    const intake = q.intake && p.intakes.includes(q.intake) ? q.intake : p.intakes[0] ?? "";
    return { service: "STUDY", title: p.name, programId: p.id, open: canApply(p.availability),
      details: [["University", p.university.name], ["Country", p.university.country.name], ["Intake", intake]],
      checklist: p.requirements.map((r) => ({ label: r.label, mandatory: r.mandatory })) };
  }
  if (q.visa || (q.purpose && q.dest && !q.job && !q.program)) {
    // A visa application: the visa type (category) and destination, the same way as a job or a program. The
    // published guidance, if any, gives the document checklist; without it the consultant confirms the documents.
    const v = { nat: (q.nat ?? "").toUpperCase(), res: (q.res ?? "").toUpperCase(), dest: (q.dest ?? "").toUpperCase(), city: (q.city ?? "").slice(0, 80), purpose: q.purpose ?? "" };
    if ((v.nat && !ISO.test(v.nat)) || (v.res && !ISO.test(v.res))) return null;
    const g = q.visa && q.visa !== "none" ? await db.query.visaGuidance.findFirst({ where: and(eq(s.visaGuidance.id, q.visa), eq(s.visaGuidance.status, "PUBLISHED")), with: { category: true, requirements: { orderBy: [asc(s.requirementItems.sortOrder)] } } }) : null;
    if (q.visa && q.visa !== "none" && !g) return null;
    if (g) { v.dest ||= g.destinationIso; v.purpose ||= g.category.slug; }
    if (!ISO.test(v.dest) || (g && g.destinationIso !== v.dest)) return null;
    const cat = g?.category ?? await db.query.visaCategories.findFirst({ where: eq(s.visaCategories.slug, v.purpose) });
    if (!cat) return null;
    // City guidance adds documents for that city.
    const city = v.city && g ? await db.query.visaGuidance.findFirst({ where: and(eq(s.visaGuidance.destinationIso, v.dest), eq(s.visaGuidance.categoryId, cat.id), eq(s.visaGuidance.status, "PUBLISHED"), sql`lower(${s.visaGuidance.destinationCity}) = lower(${v.city})`), with: { requirements: { orderBy: [asc(s.requirementItems.sortOrder)] } } }) : null;
    const items = [...(g?.requirements ?? []), ...(city?.requirements ?? [])];
    return { service: "VISA", title: g?.title ?? `${cat.name} visa: ${countryName(v.dest)}`, visaGuidanceId: g?.id, visaCategoryId: cat.id, open: cat.active, visa: v,
      details: [["Visa type", cat.name], ["Destination", `${v.city ? v.city + ", " : ""}${countryName(v.dest)}`], ...(v.nat ? [["Passport", countryName(v.nat)] as [string, string]] : []), ...(v.res ? [["Residence", countryName(v.res)] as [string, string]] : [])],
      checklist: items.map((r) => ({ label: r.label, mandatory: r.mandatory })) };
  }
  return null;
}

/** Keys passed through the apply form (only these are trusted, and they are re-resolved on submit). */
export const SELECTION_KEYS = ["job", "program", "intake", "visa", "nat", "res", "dest", "city", "purpose"] as const;

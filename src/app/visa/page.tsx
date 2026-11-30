import type { Metadata } from "next";
import { visaCategories } from "@/lib/queries";
import { db, schema as s } from "@/db";
import { eq } from "drizzle-orm";
import { countryName } from "@/lib/locations";
import { REQUIREMENT_TEXT } from "@/lib/visa-flow";
import { PageHero } from "@/components/page-hero";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { VisaChecker } from "@/components/visa-checker";

export const metadata: Metadata = { title: "Visa services" };

export default async function VisaPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const [cats, initial, guidance] = await Promise.all([visaCategories(), searchParams, db.select({ categoryId: s.visaGuidance.categoryId, dest: s.visaGuidance.destinationIso }).from(s.visaGuidance).where(eq(s.visaGuidance.status, "PUBLISHED"))]);
  const destOf = (id: string) => [...new Set(guidance.filter((g) => g.categoryId === id).map((g) => g.dest))];
  return (
    <>
      <PageHero title="Visa services" intro="Choose the type of visa and your destination to see the requirements, no account needed. When you're ready, start your visa application and a FIRST FLIGHT consultant processes it with you." />
      <div className="wrap max-w-5xl">
        <Breadcrumbs items={[{ href: "/", label: "Home" }, { label: "Visa services" }]} />
        <section aria-labelledby="vc-h" className="mb-6">
          <h2 id="vc-h" className="text-xl">Visa services we process</h2>
          <ul className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
            {cats.map((c) => {
              const d = destOf(c.id);
              return (
                <li key={c.id} className="card p-4" data-testid="visa-service">
                  <h3 className="text-lg">{c.name}</h3>
                  {c.description && <p className="mt-1 text-sm">{c.description}</p>}
                  <p className="mt-2 text-xs muted">Appointment: {REQUIREMENT_TEXT[c.appointmentRequirement].toLowerCase()} · Biometrics: {REQUIREMENT_TEXT[c.biometricsRequirement].toLowerCase()}</p>
                  {d.length > 0 && <p className="mt-1 text-xs muted">Requirements published for: {d.map((x) => countryName(x)).join(", ")}</p>}
                </li>
              );
            })}
          </ul>
        </section>
        <h2 className="mb-3 text-xl">Check the requirements</h2>
        <VisaChecker categories={cats.map((c) => ({ slug: c.slug, name: c.name }))} initial={initial} destinations={[...new Set(guidance.map((g) => g.dest))]} />
      </div>
    </>
  );
}

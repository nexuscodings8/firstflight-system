import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { visaCandidates, visaCategories } from "@/lib/queries";
import { countryName } from "@/lib/locations";
import { pickGuidance } from "@/lib/visa-match";
import { REQUIREMENT_TEXT, VISA_STAGE_LABEL, VISA_STAGES } from "@/lib/visa-flow";
import { getCurrentUser } from "@/lib/auth";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { Checklist } from "@/components/checklist";
import { Icon } from "@/components/icons";
import { PublicFee } from "@/components/public-fee";
import { countryIdByIso, publicFee } from "@/lib/public-fee";
import { date } from "@/lib/format";

export const metadata: Metadata = { title: "Visa requirements" };
const ISO = /^[A-Z]{2}$/;

// The requirements for a visa type and destination, open to everyone. "Apply for This Visa" starts a real visa
// application (registration or sign-in first if needed, the choice kept throughout), never an enquiry.
export default async function VisaResult({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const nat = q.nat?.toUpperCase() ?? "", res = q.res?.toUpperCase() ?? "", dest = q.dest?.toUpperCase() ?? "", purpose = q.purpose ?? "", city = (q.city ?? "").trim().slice(0, 80);
  if (!ISO.test(dest) || !purpose || (nat && !ISO.test(nat)) || (res && !ISO.test(res))) redirect("/visa");
  const cats = await visaCategories();
  const cat = cats.find((c) => c.slug === purpose);
  if (!cat) redirect("/visa");
  const m = pickGuidance(await visaCandidates(dest, purpose), { nationality: nat, residence: res, city });
  const inputs = { nat, res, dest, city, purpose };
  const qs = new URLSearchParams(Object.entries(inputs).filter(([, v]) => v)).toString();
  const summary = [["Visa type", cat.name], ["Destination", `${city ? city + ", " : ""}${countryName(dest)}`], ["Passport", nat ? countryName(nat) : "Not specified"], ["Residence", res ? countryName(res) : "Not specified"]];
  const items = m.guidance ? [...m.guidance.requirements, ...(m.cityExtra?.requirements ?? [])] : [];
  const fee = await publicFee({ service: "VISA", visaCategoryId: cat.id, countryId: await countryIdByIso(dest) });
  const local = [m.guidance?.localGuidance, m.cityExtra?.localGuidance].filter(Boolean) as string[];
  const start = `/apply/start?visa=${m.guidance?.id ?? "none"}&${qs}`;
  const user = await getCurrentUser();
  const confirm = m.needsConsultation; // requirements not checked recently, under review, or not published yet

  return (
    <div className="wrap max-w-5xl">
      <Breadcrumbs items={[{ href: "/", label: "Home" }, { href: `/visa?${qs}`, label: "Visa services" }, { label: "Requirements" }]} />
      <div className="card grid gap-2 p-4 sm:grid-cols-4">{summary.map(([k, v]) => <div key={k}><p className="text-xs muted">{k}</p><p className="font-semibold">{v}</p></div>)}</div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <section className="card p-6 sm:p-8">
          <h1 className="text-2xl sm:text-3xl">{m.guidance?.title ?? `${cat.name} visa for ${countryName(dest)}`}</h1>
          {confirm && (
            <p className="mt-3 flex gap-2 rounded-xl border border-gold bg-gold/10 p-3 text-sm" data-testid="requirements-to-confirm"><Icon name="alert" className="size-5 shrink-0 text-amber-700" />
              {m.reason === "none" ? "We don't have published requirements for this combination yet. Start your application and your consultant sends you the exact document list." : m.reason === "stale" ? "These requirements haven't been checked recently. Your consultant confirms them when you start your application." : "These requirements are being reviewed. Your consultant confirms them when you start your application."}</p>)}
          {m.guidance && <p className="mt-3 muted">{m.guidance.summary}</p>}
          {cat.description && <p className="mt-3">{cat.description}</p>}
          {items.length > 0 && <><h2 className="mt-6 text-xl">Document checklist</h2><Checklist items={items} /></>}
          {local.length > 0 && <div className="mt-6 rounded-xl bg-mist p-4"><h2 className="text-lg">Local guidance{city ? ` for ${city}` : ""}</h2>{local.map((l) => <p key={l} className="mt-1">{l}</p>)}</div>}
          <h2 className="mt-6 text-xl">How we process it</h2>
          <ol className="mt-2 grid gap-1 text-sm">{VISA_STAGES.map((st, i) => <li key={st}><strong>{i + 1}. {VISA_STAGE_LABEL[st]}</strong></li>)}</ol>
          <p className="mt-2 text-sm muted">Appointment: {REQUIREMENT_TEXT[cat.appointmentRequirement].toLowerCase()} · Biometrics: {REQUIREMENT_TEXT[cat.biometricsRequirement].toLowerCase()}{cat.processingNotes ? ` · ${cat.processingNotes}` : ""}</p>
        </section>
        <aside className="space-y-4">
          <div className="card p-6" data-testid="visa-apply">
            <h2 className="text-lg">Want us to process your visa?</h2>
            <PublicFee fee={fee} />
            <Link href={start} className="btn-gold mt-3 w-full">Apply for This Visa</Link>
            <p className="mt-2 text-xs muted">{user ? "Your visa application opens in your portal straight away." : "You'll create a free account (or sign in) first. Your visa type and destination are kept, and your application opens as soon as you're in."}</p>
            <Link href={`/enquire?type=VISA_CONSULTATION&${qs}`} className="mt-3 block text-center text-sm font-semibold text-brand underline">Just have a question? Ask a consultant</Link>
          </div>
          {m.guidance && (
            <div className="card p-6">
              <h2 className="text-lg">Official source</h2>
              <a href={m.guidance.sourceUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 font-semibold text-brand underline">{m.guidance.sourceName} <Icon name="external" className="size-4" /></a>
              <p className="mt-3 text-sm"><span className="muted">Last checked:</span> <strong>{date(m.guidance.lastCheckedAt)}</strong></p>
              {m.guidance.processingTime && <p className="mt-1 text-sm"><span className="muted">Processing time:</span> {m.guidance.processingTime}</p>}
              {m.guidance.feeNote && <p className="mt-1 text-sm"><span className="muted">Fee:</span> {m.guidance.feeNote}</p>}
              <p className="mt-3 text-xs muted">Requirements can change. Always confirm with the official source before you apply.</p>
            </div>)}
        </aside>
      </div>
    </div>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { adImage, isLive } from "@/lib/ads";
import { date } from "@/lib/format";
import { PreviewBanner } from "@/components/preview-banner";

type P = { params: Promise<{ id: string }> };
async function load(id: string) {
  const [a] = await db.select().from(s.promotions).where(eq(s.promotions.id, id.slice(0, 64)));
  if (!a) return null;
  if (isLive(a)) return { a, preview: false, upcoming: false };
  // Not live (inactive, not started or expired): only Content managers and administrators can preview it.
  const u = await getCurrentUser();
  return u && (u.role === "ADMIN" || u.role === "CONTENT_MANAGER") ? { a, preview: true, upcoming: +a.startsAt > Date.now() } : null;
}

export async function generateMetadata({ params }: P) {
  const r = await load((await params).id);
  return { title: r ? r.a.title : "Promotion" };
}

export default async function PromotionPage({ params }: P) {
  const r = await load((await params).id);
  if (!r) notFound();
  const { a, preview, upcoming } = r;
  const img = adImage(a);
  // The button leads on to the ad's chosen destination, unless that destination is this page.
  const next = a.ctaUrl && a.ctaUrl !== `/promotions/${a.id}` ? a.ctaUrl : null;
  return (
    <>
      {preview && <PreviewBanner status={a.status} editHref={`/staff/ads/${a.id}`} note={a.status !== "PUBLISHED" ? "inactive, visitors can't see this promotion." : upcoming ? `scheduled, visitors see it from ${date(a.startsAt)}.` : "expired, visitors no longer see it."} />}
      <article className="wrap grid gap-8 py-10 lg:grid-cols-[1.1fr_1fr] lg:items-center" data-testid="promotion-details">
        <div className="overflow-hidden rounded-3xl bg-[linear-gradient(135deg,var(--color-brand),var(--color-navy))]">
          {img ? <img src={img} alt="" className="aspect-[16/9] w-full object-cover" /> : <div className="grid aspect-[16/9] place-items-center p-8 text-center font-display text-3xl font-extrabold tracking-wide text-gold">FIRST FLIGHT</div>}
        </div>
        <div>
          <p className="eyebrow">Promotion</p>
          <h1 className="mt-1 text-3xl sm:text-4xl">{a.title}</h1>
          <p className="mt-4 whitespace-pre-line text-lg text-ink/85">{a.body}</p>
          <p className="mt-4 text-sm font-semibold muted">Offer valid {date(a.startsAt)} – {date(a.expiresAt)}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {next && <Link href={next} className="btn-gold">{a.ctaLabel || "Learn More"}</Link>}
            <Link href="/contact" className="btn-ghost">Talk to a consultant</Link>
          </div>
        </div>
      </article>
    </>
  );
}

import Link from "next/link";
import { asc } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { adImage, adState, isLive } from "@/lib/ads";
import { date } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { Empty } from "@/components/cards";
import { AdFields } from "./ad-fields";
import { moveAd, saveAd } from "./actions";

export const metadata = { title: "Promotional ads" };

export default async function AdsPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  await requireUser(["ADMIN", "CONTENT_MANAGER"], "/staff/ads");
  const sp = await searchParams;
  const ads = await db.select().from(s.promotions).orderBy(asc(s.promotions.sortOrder), asc(s.promotions.createdAt));
  const now = new Date();
  const live = ads.filter((a) => isLive(a, now)).length;
  return (
    <div className="grid gap-5">
      <div><h1 className="text-[clamp(26px,3vw,36px)]">Promotional ads</h1>
        <p className="mt-1 max-w-3xl text-sm muted">Ads slide slowly, one at a time, in the banner under the website&apos;s main navigation. Only active ads inside their start and expiry dates are shown; expired ads disappear automatically. {live} live now.</p></div>
      {sp.deleted && <p role="status" className="text-sm font-medium text-emerald-700">Ad deleted.</p>}
      <section className="card p-5" aria-labelledby="ads-h">
        <h2 id="ads-h" className="mb-3 text-xl">All ads</h2>
        {ads.length ? <ol className="divide-y divide-line">{ads.map((a, k) => {
          const st = adState(a, +now), img = adImage(a);
          return (
            <li key={a.id} className="flex flex-wrap items-center gap-3 py-3" data-testid="ad-row" data-title={a.title}>
              <span className="w-6 text-sm muted">{k + 1}.</span>
              <div className="h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-[linear-gradient(135deg,var(--color-brand),var(--color-navy))]">{img && <img src={img} alt="" className="size-full object-cover" />}</div>
              <div className="min-w-0 flex-1"><Link href={`/staff/ads/${a.id}`} className="font-semibold text-brand underline">{a.title}</Link>
                <p className="text-xs muted">{date(a.startsAt)} – {date(a.expiresAt)} · {a.ctaLabel || "no button"} → {a.ctaUrl || "details page"}</p></div>
              <span className={`badge ${st.cls}`} data-testid="ad-state">{st.label}</span>
              <div className="flex gap-1">
                {k > 0 && <ActionForm action={moveAd} submit="↑" className="grid" buttonClass="btn-ghost btn-sm px-2" resetOnSuccess={false}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="dir" value="up" /></ActionForm>}
                {k < ads.length - 1 && <ActionForm action={moveAd} submit="↓" className="grid" buttonClass="btn-ghost btn-sm px-2" resetOnSuccess={false}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="dir" value="down" /></ActionForm>}
              </div>
            </li>
          );
        })}</ol> : <Empty title="No ads yet" />}
      </section>
      <section className="card p-5" aria-labelledby="new-h">
        <h2 id="new-h" className="text-xl">Create an ad</h2>
        <p className="mt-1 text-sm muted">Leave it inactive to check the preview first, then activate it from its page.</p>
        <ActionForm action={saveAd} submit="Create ad" className="mt-3 grid gap-3 sm:grid-cols-2" resetOnSuccess={false}>
          <AdFields nextOrder={(ads.at(-1)?.sortOrder ?? 0) + 1} />
        </ActionForm>
      </section>
    </div>
  );
}

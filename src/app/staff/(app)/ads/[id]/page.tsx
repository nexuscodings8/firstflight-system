import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { adHref, adImage, adState } from "@/lib/ads";
import { date } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { PromoCarousel } from "@/components/promo-carousel";
import { AdFields } from "../ad-fields";
import { deleteAd, saveAd, setAdActive } from "../actions";

export const metadata = { title: "Promotional ad" };

export default async function AdPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }) {
  await requireUser(["ADMIN", "CONTENT_MANAGER"], "/staff/ads");
  const { id } = await params;
  const sp = await searchParams;
  const [a] = await db.select().from(s.promotions).where(eq(s.promotions.id, id.slice(0, 64)));
  if (!a) notFound();
  const st = adState(a, +new Date());
  const updater = a.updatedById ? (await db.select({ name: s.users.name }).from(s.users).where(eq(s.users.id, a.updatedById)))[0] : null;
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><Link href="/staff/ads" className="text-sm text-brand underline">← Promotional ads</Link>
          <h1 className="mt-1 text-[clamp(24px,3vw,34px)]">{a.title}</h1>
          <p className="mt-1 text-sm"><span className={`badge ${st.cls}`} data-testid="ad-state">{st.label}</span> <span className="muted">Shown {date(a.startsAt)} – {date(a.expiresAt)}{updater ? ` · last changed by ${updater.name}` : ""}</span></p></div>
        <ActionForm action={setAdActive} submit={a.status === "PUBLISHED" ? "Deactivate" : "Activate"} className="grid justify-items-end" buttonClass={a.status === "PUBLISHED" ? "btn-ghost btn-sm" : "btn-primary btn-sm"} resetOnSuccess={false}>
          <input type="hidden" name="id" value={a.id} /><input type="hidden" name="to" value={a.status === "PUBLISHED" ? "off" : "on"} />
        </ActionForm>
      </div>
      {sp.created && <p role="status" className="text-sm font-medium text-emerald-700">Ad created. Check the preview below, then activate it.</p>}
      <section aria-labelledby="pv-h" className="card overflow-hidden">
        <h2 id="pv-h" className="px-5 pt-4 text-xl">Preview</h2>
        <p className="px-5 text-sm muted">Exactly as visitors see it in the banner. <Link className="text-brand underline" href={`/promotions/${a.id}`}>Open the promotion details page</Link>{a.ctaUrl ? <> · leads to <span className="font-mono">{a.ctaUrl}</span></> : null}</p>
        <div className="mt-3" data-testid="ad-preview"><PromoCarousel ads={[{ id: a.id, title: a.title, body: a.body, cta: a.ctaLabel || null, href: adHref(a), img: adImage(a) }]} /></div>
      </section>
      <section className="card p-5" aria-labelledby="ed-h">
        <h2 id="ed-h" className="text-xl">Edit</h2>
        <ActionForm action={saveAd} submit="Save changes" className="mt-3 grid gap-3 sm:grid-cols-2" resetOnSuccess={false}><AdFields a={a} /></ActionForm>
      </section>
      <section className="card p-5" aria-labelledby="del-h">
        <h2 id="del-h" className="text-xl">Delete</h2>
        <p className="mt-1 text-sm muted">Removes the ad for good. To stop showing it for now, deactivate it instead.</p>
        <ActionForm action={deleteAd} submit="Delete ad" className="mt-3 flex flex-wrap items-end gap-2" buttonClass="btn-sm btn border border-red-300 bg-white text-red-700 hover:bg-red-50">
          <input type="hidden" name="id" value={a.id} />
          <div><label className="label" htmlFor="del-c">Type the title to confirm</label><input id="del-c" name="confirm" className="input" autoComplete="off" /></div>
        </ActionForm>
      </section>
    </div>
  );
}

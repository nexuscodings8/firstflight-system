import { CTA_LABELS, type Ad } from "@/lib/ads";

const ymd = (d: Date | null | undefined) => (d ? new Date(+d + 2 * 3_600_000).toISOString().slice(0, 10) : "");

/** The fields of a promotional ad (create and edit). */
export function AdFields({ a, nextOrder }: { a?: Ad; nextOrder?: number }) {
  const own = !a?.ctaUrl;
  return (
    <>
      {a && <input type="hidden" name="id" value={a.id} />}
      <div className="sm:col-span-2"><label className="label" htmlFor="ad-title">Title</label><input id="ad-title" name="title" className="input" maxLength={100} required defaultValue={a?.title} /></div>
      <div className="sm:col-span-2"><label className="label" htmlFor="ad-body">Short description</label><textarea id="ad-body" name="body" className="input min-h-20" maxLength={400} required defaultValue={a?.body} /></div>
      <div className="sm:col-span-2">
        <label className="label" htmlFor="ad-image">Image (JPG or PNG, wide, e.g. 1200 × 675)</label>
        <input id="ad-image" name="image" type="file" accept="image/jpeg,image/png" className="input" required={!a?.imageKey} />
        {a?.imageName && <p className="mt-1 text-xs muted">Current image: {a.imageName}. Choose a file only to replace it.</p>}
      </div>
      <div><label className="label" htmlFor="ad-cta">Button (optional)</label>
        <select id="ad-cta" name="ctaLabel" className="input" defaultValue={a ? a.ctaLabel : "Learn More"}><option value="">No button</option>{CTA_LABELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></div>
      <div><label className="label" htmlFor="ad-order">Display order</label><input id="ad-order" name="sortOrder" inputMode="numeric" className="input" defaultValue={a?.sortOrder ?? nextOrder ?? 1} /><p className="mt-1 text-xs muted">Lower numbers show first.</p></div>
      <fieldset className="sm:col-span-2">
        <legend className="label">Where the ad leads (clicking the ad or its button)</legend>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="destination" value="details" defaultChecked={own} className="size-4 accent-brand" /> Its own promotion details page</label>
        <label className="mt-1 flex items-center gap-2 text-sm"><input type="radio" name="destination" value="link" defaultChecked={!own} className="size-4 accent-brand" /> A service, campaign or application page</label>
        <label className="label mt-2" htmlFor="ad-link">Destination page or address</label>
        <input id="ad-link" name="link" className="input" placeholder="/apply/start, /visa, /study or https://…" defaultValue={a?.ctaUrl ?? ""} maxLength={500} />
      </fieldset>
      <div><label className="label" htmlFor="ad-start">Start date</label><input id="ad-start" name="startsAt" type="date" className="input" required defaultValue={ymd(a?.startsAt)} /></div>
      <div><label className="label" htmlFor="ad-end">Expiry date (last day shown)</label><input id="ad-end" name="expiresAt" type="date" className="input" required defaultValue={ymd(a?.expiresAt)} /></div>
      <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="active" defaultChecked={a?.status === "PUBLISHED"} className="size-4 accent-brand" /> Active (shows on the website between its dates)</label>
    </>
  );
}

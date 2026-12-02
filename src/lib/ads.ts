import "server-only";
// Promotional ads: the animated banner under the website's main navigation. An ad shows only while it is
// active (PUBLISHED) and inside its start and expiry dates; anything else stays invisible to the public.
import { and, asc, eq, gt, lte } from "drizzle-orm";
import { db, schema as s } from "@/db";

export type Ad = typeof s.promotions.$inferSelect;

/** Where an ad leads: its own details page, or the page/link Content chose. */
export const adHref = (a: Pick<Ad, "id" | "ctaUrl">) => a.ctaUrl || `/promotions/${a.id}`;
export const isLive = (a: Pick<Ad, "status" | "startsAt" | "expiresAt">, now = new Date()) => a.status === "PUBLISHED" && +a.startsAt <= +now && +a.expiresAt > +now;
export const adImage = (a: Pick<Ad, "id" | "imageKey" | "updatedAt">) => (a.imageKey ? `/api/promo-image/${a.id}?v=${a.updatedAt ? +a.updatedAt : 0}` : null);

/** Ads shown right now, in display order. */
export async function liveAds() {
  const now = new Date();
  return db.select().from(s.promotions).where(and(eq(s.promotions.status, "PUBLISHED"), lte(s.promotions.startsAt, now), gt(s.promotions.expiresAt, now)))
    .orderBy(asc(s.promotions.sortOrder), asc(s.promotions.expiresAt)).catch(() => [] as Ad[]);
}

export const CTA_LABELS = ["Learn More", "View Promotion", "Explore Offer", "Apply Now"] as const;

/** How an ad stands for the management list. */
export function adState(a: { status: string; startsAt: Date; expiresAt: Date }, now: number) {
  if (a.status !== "PUBLISHED") return { label: "Inactive", cls: "bg-slate-100 text-slate-600" };
  if (+a.expiresAt <= now) return { label: "Expired", cls: "bg-red-50 text-red-700" };
  if (+a.startsAt > now) return { label: "Scheduled", cls: "bg-amber-50 text-amber-800" };
  return { label: "Live", cls: "bg-emerald-50 text-emerald-700" };
}

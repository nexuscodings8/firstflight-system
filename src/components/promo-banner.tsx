import { adHref, adImage, liveAds } from "@/lib/ads";
import { PromoCarousel } from "./promo-carousel";

/** Loads the live promotional ads for the banner under the main navigation (nothing when there are none). */
export async function PromoBanner() {
  const ads = await liveAds();
  if (!ads.length) return null;
  return <PromoCarousel ads={ads.map((a) => ({ id: a.id, title: a.title, body: a.body, cta: a.ctaLabel || null, href: adHref(a), img: adImage(a) }))} />;
}

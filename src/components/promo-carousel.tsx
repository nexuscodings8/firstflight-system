"use client";
// The promotional ads banner under the main navigation: one ad at a time, sliding slowly to the next.
// It pauses while the pointer is over it or a control has focus, has a pause button, and doesn't move on its own
// for visitors who ask for reduced motion. Slides that aren't showing are hidden from screen readers and the Tab key.
import Link from "next/link";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

export type PromoSlide = { id: string; title: string; body: string; cta: string | null; href: string; img: string | null };
const EVERY_MS = 7000;
const RM = "(prefers-reduced-motion: reduce)";
const watchMotion = (cb: () => void) => { const m = window.matchMedia(RM); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };

export function PromoCarousel({ ads }: { ads: PromoSlide[] }) {
  const n = ads.length;
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false); // the visitor's choice (button)
  const [held, setHeld] = useState(false); // hover or keyboard focus
  const still = useSyncExternalStore(watchMotion, () => window.matchMedia(RM).matches, () => false); // prefers-reduced-motion
  const go = useCallback((to: number) => setI(((to % n) + n) % n), [n]);
  const running = n > 1 && !paused && !held && !still;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setI((x) => (x + 1) % n), EVERY_MS);
    return () => clearInterval(t);
  }, [running, n, i]);

  if (!n) return null;
  return (
    <section aria-roledescription="carousel" aria-label="Promotions" data-testid="promo-carousel" data-running={running ? "yes" : "no"}
      className="border-b border-line bg-mist"
      onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setHeld(false); }}>
      <div className="wrap relative py-3">
        <div className="overflow-hidden rounded-2xl">
          <div className={`flex ${still ? "" : "transition-transform duration-[1400ms] ease-in-out"}`} style={{ transform: `translateX(-${i * 100}%)` }} aria-live={running ? "off" : "polite"}>
            {ads.map((a, k) => (
              <div key={a.id} className="w-full shrink-0" role="group" aria-roledescription="slide" aria-label={`${k + 1} of ${n}`} aria-hidden={k !== i} inert={k !== i} data-testid="promo-slide" data-active={k === i ? "yes" : "no"}>
                <Link href={a.href} className="group grid overflow-hidden rounded-2xl bg-white ring-1 ring-line transition hover:ring-brand sm:grid-cols-[minmax(0,280px)_1fr] md:grid-cols-[minmax(0,340px)_1fr]" data-testid="promo-link">
                  <div className="relative bg-[linear-gradient(135deg,var(--color-brand),var(--color-navy))]">
                    {a.img
                      ? <img src={a.img} alt="" className="h-36 w-full object-cover sm:h-full sm:min-h-40" loading={k === 0 ? "eager" : "lazy"} />
                      : <div className="grid h-28 place-items-center pt-4 font-display text-2xl font-extrabold tracking-wide text-gold sm:h-full sm:min-h-40 sm:pt-0">FIRST FLIGHT</div>}
                    <span className="absolute left-3 top-3 rounded-full bg-gold px-2.5 py-0.5 text-xs font-bold text-ink">Promotion</span>
                  </div>
                  <div className="flex flex-col justify-center gap-2 p-4 sm:p-6 sm:pr-24">
                    <h2 className="text-lg leading-snug sm:text-2xl">{a.title}</h2>
                    <p className="line-clamp-2 text-sm text-ink/80 sm:text-base">{a.body}</p>
                    {a.cta && <span className="btn-primary btn-sm mt-1 self-start group-hover:bg-brand-dark">{a.cta}</span>}
                  </div>
                </Link>
              </div>
            ))}
          </div>
        </div>
        {n > 1 && (
          <div className="mt-2 flex items-center justify-center gap-2 sm:absolute sm:bottom-6 sm:right-12 sm:mt-0">
            <button type="button" onClick={() => go(i - 1)} className="grid size-8 place-items-center rounded-full bg-white text-brand ring-1 ring-line hover:ring-brand" aria-label="Previous promotion">‹</button>
            <div className="flex items-center gap-1.5" role="group" aria-label="Choose a promotion">
              {ads.map((a, k) => (
                <button key={a.id} type="button" onClick={() => go(k)} aria-label={`Show promotion ${k + 1} of ${n}: ${a.title}`} aria-current={k === i ? "true" : undefined}
                  className={`h-2.5 rounded-full transition-all ${k === i ? "w-6 bg-brand" : "w-2.5 bg-brand/30 hover:bg-brand/60"}`} />
              ))}
            </div>
            <button type="button" onClick={() => go(i + 1)} className="grid size-8 place-items-center rounded-full bg-white text-brand ring-1 ring-line hover:ring-brand" aria-label="Next promotion">›</button>
            <button type="button" onClick={() => setPaused((p) => !p)} className="grid size-8 place-items-center rounded-full bg-white text-xs font-bold text-brand ring-1 ring-line hover:ring-brand" aria-label={paused ? "Play promotions" : "Pause promotions"} aria-pressed={paused}>
              {paused ? "▶" : "❚❚"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

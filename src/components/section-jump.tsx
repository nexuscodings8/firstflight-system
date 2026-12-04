"use client";
import { useEffect, useState } from "react";

/**
 * "On this page": links to each section of a long page, kept at the top while scrolling. The section being read is
 * highlighted. Scrolls sideways inside itself on narrow screens (the page never does).
 */
export function SectionJump({ items }: { items: [id: string, title: string][] }) {
  const [current, setCurrent] = useState(items[0]?.[0]);
  useEffect(() => {
    const els = items.map(([id]) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    const io = new IntersectionObserver((entries) => {
      const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (seen) setCurrent(seen.target.id);
    }, { rootMargin: "-90px 0px -60% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [items]);
  if (items.length < 3) return null;
  return (
    <nav aria-label="On this page" className="no-print sticky top-0 z-20 -mx-4 min-w-0 border-b border-line bg-mist/95 px-4 py-2 backdrop-blur sm:-mx-[max(2rem,3vw)] sm:px-[max(2rem,3vw)]" data-testid="section-jump">
      <ul className="flex gap-1.5 overflow-x-auto [scrollbar-width:thin]">
        {items.map(([id, title]) => (
          <li key={id} className="shrink-0">
            <a href={`#${id}`} aria-current={current === id ? "location" : undefined}
              className={`inline-flex min-h-9 items-center rounded-full border px-3.5 text-sm font-semibold transition ${current === id ? "border-brand bg-brand text-white" : "border-line bg-white text-ink hover:border-brand hover:text-brand"}`}>{title}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

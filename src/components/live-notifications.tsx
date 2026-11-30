"use client";
// Receives notifications as they happen (Server-Sent Events) and refreshes the page's server data, so the
// bell count, the unread markers and each section's notices update without reloading. New notifications are
// also shown briefly as a toast with a link to the record they're about.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

type Item = { id: string; title: string; body: string; link: string | null };

/** `since`: when the page was rendered on the server. Only notifications after it are announced. */
export function LiveNotifications({ since }: { since: number }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const es = new EventSource(`/api/notifications/stream?since=${since}`);
    const seen = new Set<string>();
    const on = (e: MessageEvent<string>) => {
      let d: { unread: number; items: Item[]; first: boolean };
      try { d = JSON.parse(e.data); } catch { return; }
      const fresh = d.items.filter((n) => !seen.has(n.id));
      fresh.forEach((n) => seen.add(n.id));
      document.documentElement.dataset.unread = String(d.unread);
      if (d.first && !fresh.length) return; // initial state: the page is already up to date
      router.refresh();
      if (fresh.length) setItems((cur) => [...cur, ...fresh].slice(-3));
    };
    es.addEventListener("notice", on as EventListener);
    return () => { es.removeEventListener("notice", on as EventListener); es.close(); };
  }, [router, since]);
  useEffect(() => {
    if (!items.length) return;
    const t = setTimeout(() => setItems((cur) => cur.slice(1)), 8000);
    return () => clearTimeout(t);
  }, [items]);
  return (
    <div aria-live="polite" className="no-print pointer-events-none fixed right-4 top-4 z-50 grid w-[min(24rem,calc(100vw-2rem))] gap-2">
      {items.map((n) => (
        <div key={n.id} role="status" data-testid="live-notice" className="pointer-events-auto rounded-xl border border-brand/20 bg-white p-3 text-sm shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold">{n.title}</p>
            <button type="button" aria-label="Dismiss" className="muted" onClick={() => setItems((cur) => cur.filter((x) => x.id !== n.id))}>×</button>
          </div>
          <p className="muted">{n.body}</p>
          {n.link && <Link href={n.link} className="mt-1 inline-block font-semibold text-brand underline" onClick={() => setItems((cur) => cur.filter((x) => x.id !== n.id))}>Open</Link>}
        </div>
      ))}
    </div>
  );
}

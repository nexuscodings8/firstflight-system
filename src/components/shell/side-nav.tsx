"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Icon } from "../icons";

/** One menu link. `group` puts it under a heading; items without a group (the overview) come first. */
export type NavItem = { href: string; label: string; icon: string; count?: number; group?: string };

/** The best-matching item is active: same path (and query, if the item has one), else the longest path prefix. */
function activeHref(items: NavItem[], path: string, query: URLSearchParams) {
  let best: { href: string; score: number } | null = null;
  for (const it of items) {
    const [p, q] = it.href.split("?");
    const params = new URLSearchParams(q ?? "");
    const queryOk = [...params].every(([k, v]) => query.get(k) === v);
    if (!queryOk) continue;
    let score = -1;
    if (path === p) score = 1000 + p.length + [...params].length * 10;
    else if (p !== "/portal" && p !== "/staff" && path.startsWith(p + "/")) score = p.length;
    if (score > (best?.score ?? -1)) best = { href: it.href, score };
  }
  return best?.href;
}

/** Items grouped by heading, groups in the order they first appear, items in their own order. */
export function groupNav(items: NavItem[]) {
  const groups: { title: string; items: NavItem[] }[] = [];
  for (const it of items) {
    const title = it.group ?? "";
    let g = groups.find((x) => x.title === title);
    if (!g) groups.push((g = { title, items: [] }));
    g.items.push(it);
  }
  return groups.sort((a, b) => (a.title === "" ? -1 : b.title === "" ? 1 : 0));
}

function Links({ items, active, onPick }: { items: NavItem[]; active?: string; onPick: () => void }) {
  return (
    <ul className="grid gap-0.5">
      {items.map((it) => {
        const on = it.href === active;
        return (
          <li key={it.href}>
            <Link href={it.href} aria-current={on ? "page" : undefined} onClick={onPick}
              className={`relative flex min-h-10 items-center gap-3 rounded-[10px] px-3 py-1.5 text-[15px] transition-colors ${on ? "bg-white/15 font-bold text-white before:absolute before:-left-3 before:top-2 before:bottom-2 before:w-1 before:rounded-r before:bg-gold" : "font-medium text-white/80 hover:bg-white/10 hover:text-white"}`}>
              <span className={on ? "text-gold" : "opacity-80"}><Icon name={it.icon} className="size-5" /></span>
              <span className="min-w-0 flex-1">{it.label}</span>
              {!!it.count && <span className="rounded-full bg-gold px-2 py-px text-xs font-bold text-ink">{it.count}<span className="sr-only"> waiting</span></span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The portal menu. Wide screens: a sidebar with the items under group headings. Phones and tablets: a bar with the
 * current page and a "Menu" button that opens the same grouped list (closed again after choosing a page).
 */
export function SideNav({ items, name, roleLabel }: { items: NavItem[]; name: string; roleLabel: string }) {
  const path = usePathname();
  const query = useSearchParams();
  const active = activeHref(items, path, query);
  const current = items.find((i) => i.href === active);
  const waiting = items.reduce((n, i) => n + (i.count ?? 0), 0);
  const [open, setOpen] = useState(false);
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0] ?? "").join("").toUpperCase();
  const groups = groupNav(items);
  return (
    <nav aria-label="Sections" className="no-print bg-[#0d2a66] text-white lg:min-h-[calc(100vh-80px)] lg:px-3 lg:py-4">
      <div className="hidden items-center gap-2.5 border-b border-white/15 px-2 pb-4 lg:flex">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-gold font-display text-[15px] font-extrabold text-ink">{initials}</span>
        <span className="min-w-0 leading-tight"><span className="block truncate font-semibold">{name}</span><span className="text-sm text-white/65">{roleLabel}</span></span>
      </div>
      {/* Phones and tablets: current page + Menu button */}
      <div className="flex items-center gap-3 px-4 py-2 lg:hidden">
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{current?.label ?? "Menu"}</span>
        <button type="button" aria-expanded={open} aria-controls="portal-menu" onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 items-center gap-2 rounded-xl bg-white/10 px-3.5 font-semibold hover:bg-white/20">
          <Icon name={open ? "close" : "menu"} className="size-5" /> Menu
          {waiting > 0 && !open && <span className="rounded-full bg-gold px-2 py-px text-xs font-bold text-ink">{waiting}<span className="sr-only"> waiting</span></span>}
        </button>
      </div>
      <div id="portal-menu" className={`${open ? "block" : "hidden"} max-h-[75vh] overflow-y-auto border-t border-white/15 px-3 pb-4 lg:block lg:max-h-none lg:overflow-visible lg:border-0 lg:px-0 lg:pb-0`}>
        {groups.map((g) => (
          <div key={g.title || "main"} className="mt-3">
            {g.title && <p className="mb-1 px-3 text-[11px] font-bold uppercase tracking-[.14em] text-white/50">{g.title}</p>}
            <Links items={g.items} active={active} onPick={() => setOpen(false)} />
          </div>
        ))}
      </div>
    </nav>
  );
}

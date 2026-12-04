import Link from "next/link";
import type { CurrentUser } from "@/lib/auth";
import { staffNav } from "@/lib/staff-nav";
import { Icon } from "./icons";

/**
 * "Waiting for you": every queue in this person's menu that has work in it, with the same counts as the menu,
 * so pending actions are visible on the dashboard without scanning the sidebar.
 */
export async function PendingWork({ user }: { user: CurrentUser }) {
  const items = (await staffNav(user)).filter((i) => (i.count ?? 0) > 0 && i.href !== "/staff/notifications");
  return (
    <section className="card p-5" aria-labelledby="pw-h" data-testid="pending-work">
      <h2 id="pw-h" className="text-xl">Waiting for you</h2>
      {items.length ? (
        <ul className="mt-3 grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(min(100%,15rem),1fr))]">
          {items.map((i) => (
            <li key={i.href}>
              <Link href={i.href} className="flex min-h-12 items-center gap-3 rounded-xl border border-line bg-white px-3 py-2 transition hover:border-brand hover:bg-mist" data-testid="pending-item">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand"><Icon name={i.icon} className="size-5" /></span>
                <span className="min-w-0 flex-1 text-sm font-semibold leading-snug">{i.label}{i.group && <span className="block text-xs font-normal muted">{i.group}</span>}</span>
                <span className="rounded-full bg-gold px-2.5 py-0.5 text-sm font-bold text-ink">{i.count}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm muted">Nothing is waiting: every queue is clear.</p>}
    </section>
  );
}

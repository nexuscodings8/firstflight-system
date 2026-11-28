import { and, desc, gt, isNull } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { getCurrentUser } from "@/lib/auth";
import { mineWhere, unreadCount } from "@/lib/notices";

// Live notifications (Server-Sent Events). Each signed-in person gets only their own notifications and their
// department's, exactly as the notification center shows them. The stream checks for changes every few seconds,
// sends the new ones and the unread count, and closes after a few minutes; the browser reconnects by itself,
// which also re-checks the session, so a signed-out or deactivated account stops receiving anything.
export const dynamic = "force-dynamic";
const TICK_MS = 2500;
const LIFETIME_MS = 4 * 60_000;
const LOOK_BACK_MS = 30_000; // a transaction that commits late writes an earlier time: look back, skip what was sent

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Sign in required", { status: 401 });
  const enc = new TextEncoder();
  const where = mineWhere(user);
  // Only notifications created after the page opened are announced (the page already shows the earlier ones).
  // On reconnect the browser sends the last event id, the time of the last one it got.
  const last = req.headers.get("last-event-id");
  const since = new URL(req.url).searchParams.get("since");
  const valid = (v: string | null) => !!v && /^\d{13}$/.test(v) && Math.abs(Number(v) - Date.now()) < 86_400_000;
  // The page's own render time (so nothing created while it loaded is missed or repeated), or the last event received.
  const from = valid(last) ? Number(last) : valid(since) ? Number(since) : Date.now();
  let newest = from;
  let lastUnread = -1;
  const sent = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      const started = Date.now();
      let closed = false;
      const close = () => { if (closed) return; closed = true; clearTimeout(timer); try { ctrl.close(); } catch { /* already closed */ } };
      req.signal.addEventListener("abort", close);
      const write = (s: string) => { if (!closed) ctrl.enqueue(enc.encode(s)); };
      write("retry: 3000\n\n");
      const tick = async () => {
        if (closed) return;
        try {
          const rows = await db.select({ id: s.notifications.id, title: s.notifications.title, body: s.notifications.body, link: s.notifications.link, createdAt: s.notifications.createdAt })
            .from(s.notifications).where(and(where, isNull(s.notifications.readAt), gt(s.notifications.createdAt, new Date(newest - LOOK_BACK_MS))))
            .orderBy(desc(s.notifications.createdAt)).limit(20);
          const fresh = rows.filter((n) => +n.createdAt > from && !sent.has(n.id)).slice(0, 5).reverse();
          for (const n of fresh) { sent.add(n.id); newest = Math.max(newest, +n.createdAt); }
          const unread = await unreadCount(user);
          if (fresh.length || unread !== lastUnread) {
            write(`id: ${newest}\nevent: notice\ndata: ${JSON.stringify({ unread, first: lastUnread === -1, items: fresh.map(({ id, title, body, link }) => ({ id, title, body, link })) })}\n\n`);
            lastUnread = unread;
          } else write(": ping\n\n");
        } catch { /* a failed check is retried on the next tick */ }
        if (Date.now() - started > LIFETIME_MS) return close();
        timer = setTimeout(tick, TICK_MS);
      };
      await tick();
    },
    cancel() { clearTimeout(timer); },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
}

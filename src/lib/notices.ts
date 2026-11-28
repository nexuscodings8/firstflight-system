import "server-only";
// Who sees which notifications, and the unread count, in one place: the bell, the dashboards, the section
// notices and the live stream all use these, so counts and lists always agree.
import { and, count, eq, inArray, isNull, or, type SQL } from "drizzle-orm";
import { db, schema as s } from "@/db";

type Viewer = { id: string; role: string };
type Exec = Pick<typeof db, "update">;

/** A person's own notifications, plus their department's (staff). Resolved notices are no longer shown. */
export function mineWhere(user: Viewer): SQL {
  const mine = user.role === "CLIENT" ? eq(s.notifications.userId, user.id)
    : or(eq(s.notifications.userId, user.id), and(isNull(s.notifications.userId), eq(s.notifications.role, user.role as "ADMIN")))!;
  return and(mine, isNull(s.notifications.resolvedAt))!;
}

export async function unreadCount(user: Viewer) {
  const [r] = await db.select({ n: count() }).from(s.notifications).where(and(mineWhere(user), isNull(s.notifications.readAt)));
  return r?.n ?? 0;
}

/**
 * Resolves notices whose cause is gone (e.g. "you will be assigned a consultant soon" once a consultant is
 * assigned). They're marked read and hidden everywhere, so they can't be shown again or counted.
 */
export async function resolveNotices(x: Exec, o: { kinds: string[]; applicationId: string }) {
  const now = new Date();
  await x.update(s.notifications).set({ resolvedAt: now, readAt: now })
    .where(and(inArray(s.notifications.kind, o.kinds), eq(s.notifications.applicationId, o.applicationId), isNull(s.notifications.resolvedAt)));
}

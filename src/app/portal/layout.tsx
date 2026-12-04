import { redirect } from "next/navigation";
import { and, count, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/auth";
import { AppShell } from "@/components/shell/app-shell";
import { OPEN_STATES } from "@/lib/refunds";
import { unreadCount } from "@/lib/notices";

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser(undefined, "/portal");
  if (user.role !== "CLIENT") redirect("/staff");
  const n = (q: Promise<{ n: number }[]>) => q.then((r) => r[0]?.n ?? 0);
  const [unread, missing, refundForms] = await Promise.all([
    unreadCount(user),
    n(db.select({ n: count() }).from(s.checklistItems).innerJoin(s.applications, eq(s.applications.id, s.checklistItems.applicationId))
      .where(and(eq(s.applications.clientId, user.id), eq(s.applications.status, "ACTIVE"), eq(s.checklistItems.mandatory, true), inArray(s.checklistItems.state, ["PENDING", "REQUESTED", "REJECTED"])))),
    n(db.select({ n: count() }).from(s.refundRequests).where(and(eq(s.refundRequests.clientId, user.id), inArray(s.refundRequests.state, OPEN_STATES)))),
  ]);
  return (
    <AppShell subtitle="Client portal" roleLabel="Client" name={user.name} home="/portal" items={[
      { href: "/portal", label: "Dashboard", icon: "grid" },
      { group: "My applications", href: "/portal/applications", label: "My applications", icon: "file" },
      { group: "My applications", href: "/portal/new", label: "New application", icon: "plus" },
      { group: "My applications", href: "/portal/documents", label: "Document center", icon: "doc", count: missing },
      { group: "Payments and requests", href: "/portal/payments", label: "Payments and balance", icon: "card" },
      { group: "Payments and requests", href: "/portal/refunds", label: "Refund requests", icon: "refund", count: refundForms },
      { group: "Payments and requests", href: "/portal/changes", label: "Service amendments", icon: "amend" },
      { group: "Help and messages", href: "/portal/notifications", label: "Notifications", icon: "bell", count: unread },
      { group: "Help and messages", href: "/portal/enquiries", label: "My enquiries", icon: "msg" },
      { group: "Help and messages", href: "/portal/support", label: "Contact support", icon: "phone" },
      { group: "Account", href: "/portal/profile", label: "Profile and settings", icon: "user" },
    ]}>{children}</AppShell>
  );
}

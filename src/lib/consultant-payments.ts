import "server-only";
// Consultant payment entry: the instalment table a consultant picks from, and the applications they may record
// payments for (only clients they're assigned to; administrators may record for any client).
import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { planConfirmed, type FeePlan } from "./fees";
import { conditionOf, conditionText } from "./schedule";

export type InstalmentRow = { index: number; label: string; expected: number; paid: number; remaining: number; dueDate: Date | null; status: string; invoiceId: string | null; invoiceNumber: string | null };

/** Every instalment of the agreed schedule with what Finance has approved on it (approved payments only). */
export async function instalmentTable(appId: string, x: typeof db = db) {
  const [app] = await x.select({ feePlan: s.applications.feePlan }).from(s.applications).where(eq(s.applications.id, appId));
  const plan = app?.feePlan as FeePlan | null;
  if (!plan) return { plan: null, confirmed: false, rows: [] as InstalmentRow[] };
  const pays = await x.select({ invoiceId: s.payments.invoiceId, amount: s.payments.amount }).from(s.payments).innerJoin(s.invoices, eq(s.invoices.id, s.payments.invoiceId)).where(eq(s.invoices.applicationId, appId));
  const paidOn = new Map<string, number>();
  for (const p of pays) paidOn.set(p.invoiceId, (paidOn.get(p.invoiceId) ?? 0) + Math.round(Number(p.amount) * 100));
  const now = Date.now();
  const rows = plan.installments.map((r, index): InstalmentRow => {
    const expected = Math.round(Number(r.amount) * 100), paid = r.invoiceId ? paidOn.get(r.invoiceId) ?? 0 : 0, remaining = Math.max(expected - paid, 0);
    const due = r.dueDate ? new Date(r.dueDate) : null;
    const status = remaining === 0 ? "Paid" : paid > 0 ? "Part paid" : r.historical ? "Paid before the platform (to confirm)" : r.invoiceId ? (due && +due < now ? "Overdue" : "Payable") : planConfirmed(plan) ? `Not payable yet (${conditionText(conditionOf(r), "staff").toLowerCase()})` : "Schedule not confirmed";
    return { index, label: r.label, expected, paid, remaining, dueDate: due, status, invoiceId: r.invoiceId, invoiceNumber: r.invoiceNumber };
  });
  return { plan, confirmed: planConfirmed(plan), rows };
}

/** Clients' applications the user may record payments for, matching a search (name, email, phone or reference). */
export async function searchClients(user: { id: string; role: string }, q: string) {
  const w: SQL[] = [];
  if (user.role === "CONSULTANT") w.push(eq(s.applications.consultantId, user.id));
  const t = q.trim();
  if (t) { const like = `%${t}%`; w.push(or(ilike(s.users.name, like), ilike(s.users.email, like), ilike(s.users.phone, like), ilike(s.applications.reference, like))!); }
  return db.select({ id: s.applications.id, reference: s.applications.reference, service: s.applications.service, status: s.applications.status, selection: s.applications.selection, clientName: s.users.name, clientEmail: s.users.email, createdAt: s.applications.createdAt })
    .from(s.applications).innerJoin(s.users, eq(s.users.id, s.applications.clientId)).where(w.length ? and(...w) : sql`true`).orderBy(desc(s.applications.createdAt)).limit(30);
}

/** Can this user record a payment on this application? */
export const mayRecord = (user: { id: string; role: string }, app: { consultantId: string | null }) => user.role === "ADMIN" || (user.role === "CONSULTANT" && app.consultantId === user.id);

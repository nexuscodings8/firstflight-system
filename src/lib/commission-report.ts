import "server-only";
import { and, eq, gte, inArray, lt } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { cents, summarize } from "./commission-calc";

/** Commission report for a period [from, to): per consultant, with employee numbers, plus totals. */
export async function commissionReport(from: string, to: string) {
  const f = new Date(`${from}T00:00:00+02:00`), t = new Date(`${to}T00:00:00+02:00`);
  t.setDate(t.getDate() + 1); // inclusive end date
  const [consultants, recs, pays, recsIn, paysIn] = await Promise.all([
    db.select({ id: s.users.id, name: s.users.name, employeeNumber: s.users.employeeNumber, active: s.users.active }).from(s.users).where(eq(s.users.role, "CONSULTANT")),
    db.select().from(s.commissions),
    db.select().from(s.commissionPayments),
    db.select().from(s.commissions).where(and(gte(s.commissions.earnedOn, f), lt(s.commissions.earnedOn, t))),
    db.select().from(s.commissionPayments).where(and(gte(s.commissionPayments.paidOn, f), lt(s.commissionPayments.paidOn, t))),
  ]);
  const rows = consultants.map((k) => {
    const all = recsIn.filter((r) => r.consultantId === k.id);
    const inP = all.filter((r) => r.status !== "CANCELLED" && r.status !== "REVERSED");
    const now = summarize(recs.filter((r) => r.consultantId === k.id), pays.filter((p) => p.consultantId === k.id));
    return {
      employeeNumber: k.employeeNumber ?? "", name: k.name, active: k.active,
      services: inP.filter((r) => r.kind !== "ADJUSTMENT").length,
      earned: inP.filter((r) => r.kind !== "ADJUSTMENT" && r.status !== "PENDING").reduce((n, r) => n + cents(r.amount), 0),
      pending: inP.filter((r) => r.status === "PENDING").reduce((n, r) => n + cents(r.amount), 0),
      adjustments: inP.filter((r) => r.kind === "ADJUSTMENT").reduce((n, r) => n + cents(r.amount), 0),
      reversed: all.filter((r) => r.status === "REVERSED").reduce((n, r) => n + cents(r.amount), 0),
      paid: paysIn.filter((p) => p.consultantId === k.id).reduce((n, p) => n + cents(p.amount), 0),
      outstanding: now.outstanding,
    };
  }).filter((r) => r.active || r.services || r.paid || r.outstanding).sort((a, b) => a.employeeNumber.localeCompare(b.employeeNumber));
  const sum = (k: "services" | "earned" | "pending" | "adjustments" | "reversed" | "paid" | "outstanding") => rows.reduce((n, r) => n + r[k], 0);
  // Each commission generated in the period, with the payment that triggered it.
  const ids = (xs: (string | null)[]) => [...new Set(xs.filter(Boolean) as string[])];
  const [apps, users] = await Promise.all([
    recsIn.length ? db.select({ id: s.applications.id, reference: s.applications.reference }).from(s.applications).where(inArray(s.applications.id, ids(recsIn.map((r) => r.applicationId)).concat(["-"]))) : [],
    recsIn.length ? db.select({ id: s.users.id, name: s.users.name }).from(s.users).where(inArray(s.users.id, ids(recsIn.flatMap((r) => [r.clientId, r.consultantId])).concat(["-"]))) : [],
  ]);
  const nm = new Map(users.map((u) => [u.id, u.name])), ref = new Map(apps.map((a) => [a.id, a.reference]));
  const details = recsIn.filter((r) => r.kind !== "ADJUSTMENT").sort((a, b) => +a.createdAt - +b.createdAt).map((r) => ({
    reference: r.reference, consultant: nm.get(r.consultantId) ?? "", client: r.clientId ? nm.get(r.clientId) ?? "" : "", application: r.applicationId ? ref.get(r.applicationId) ?? "" : "",
    service: r.service ?? "", initialPayment: r.triggerAmount ?? "", initialCurrency: r.triggerCurrency ?? "", paymentApprovedAt: r.paymentApprovedAt, amount: r.amount, status: r.status, generatedAt: r.createdAt, paidAmount: r.paidAmount,
  }));
  return { rows, details, totals: { services: sum("services"), earned: sum("earned"), pending: sum("pending"), adjustments: sum("adjustments"), reversed: sum("reversed"), paid: sum("paid"), outstanding: sum("outstanding") } };
}

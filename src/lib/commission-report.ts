import "server-only";
import { and, eq, gte, lt } from "drizzle-orm";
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
    const inP = recsIn.filter((r) => r.consultantId === k.id && r.status !== "CANCELLED");
    const now = summarize(recs.filter((r) => r.consultantId === k.id), pays.filter((p) => p.consultantId === k.id));
    return {
      employeeNumber: k.employeeNumber ?? "", name: k.name, active: k.active,
      services: inP.filter((r) => r.kind === "SERVICE").length,
      earned: inP.filter((r) => r.kind === "SERVICE" && r.status !== "PENDING").reduce((n, r) => n + cents(r.amount), 0),
      pending: inP.filter((r) => r.status === "PENDING").reduce((n, r) => n + cents(r.amount), 0),
      adjustments: inP.filter((r) => r.kind === "ADJUSTMENT").reduce((n, r) => n + cents(r.amount), 0),
      paid: paysIn.filter((p) => p.consultantId === k.id).reduce((n, p) => n + cents(p.amount), 0),
      outstanding: now.outstanding,
    };
  }).filter((r) => r.active || r.services || r.paid || r.outstanding).sort((a, b) => a.employeeNumber.localeCompare(b.employeeNumber));
  const sum = (k: "services" | "earned" | "pending" | "adjustments" | "paid" | "outstanding") => rows.reduce((n, r) => n + r[k], 0);
  return { rows, totals: { services: sum("services"), earned: sum("earned"), pending: sum("pending"), adjustments: sum("adjustments"), paid: sum("paid"), outstanding: sum("outstanding") } };
}

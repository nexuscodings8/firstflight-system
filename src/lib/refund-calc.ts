// Controlled refund rules (pure, unit-tested): what can be refunded, deductions, the payment schedule, and the
// per-service cutoff. The client never chooses an amount: it comes from approved payments only.
import { STAGES } from "./format";

const cents = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);
export const toMoney = (c: number) => (c / 100).toFixed(2);

/**
 * Total refundable: every approved payment on the application in its currency (unpaid or pending instalments
 * don't count, they have no approved payment), minus refunds already paid out on it.
 */
export function refundableTotal(payments: { amount: string; currency: string }[], paidRefunds: { amount: string | null; currency: string | null }[], currency: string) {
  const paid = payments.filter((p) => p.currency === currency).reduce((n, p) => n + cents(p.amount), 0);
  const refunded = paidRefunds.filter((r) => (r.currency ?? currency) === currency).reduce((n, r) => n + cents(r.amount), 0);
  return Math.max(0, paid - refunded);
}

/** The currency the client paid most in (normally the application's only currency). */
export function mainCurrency(payments: { amount: string; currency: string }[], fallback = "USD") {
  const by = new Map<string, number>();
  for (const p of payments) by.set(p.currency, (by.get(p.currency) ?? 0) + cents(p.amount));
  return [...by.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
}

export type Deduction = { reason: string; amount: string };
export type Part = { amount: string; dueDate: string };

/** Checks Finance's deductions against what was paid; returns the totals or the reason it's refused. */
export function applyDeductions(paidCents: number, rows: { reason: string; amount: string }[]): { error: string } | { deductions: Deduction[]; totalCents: number; finalCents: number } {
  const deductions: Deduction[] = [];
  let total = 0;
  for (const [i, r] of rows.entries()) {
    const reason = r.reason.trim(), raw = r.amount.trim();
    if (!reason && !raw) continue;
    if (!/^\d+(\.\d{1,2})?$/.test(raw.replace(/,/g, ""))) return { error: `Deduction ${i + 1}: enter an amount like 150 or 150.50.` };
    const c = cents(raw.replace(/,/g, ""));
    if (c <= 0) return { error: `Deduction ${i + 1}: the amount must be more than 0.` };
    if (reason.length < 3) return { error: `Deduction ${i + 1}: give the reason for it.` };
    deductions.push({ reason: reason.slice(0, 300), amount: toMoney(c) });
    total += c;
  }
  if (total > paidCents) return { error: `Deductions (${toMoney(total)}) are more than the total paid (${toMoney(paidCents)}).` };
  const finalCents = paidCents - total;
  if (finalCents <= 0) return { error: "After deductions nothing is left to refund. Reject the refund instead, with the reason." };
  return { deductions, totalCents: total, finalCents };
}

/** The payment schedule: one to three dated parts, not in the past, adding up exactly to the final amount. */
export function validateSchedule(finalCents: number, rows: { amount: string; dueDate: string }[], today: string): { error: string } | { parts: Part[] } {
  const parts: Part[] = [];
  for (const [i, r] of rows.entries()) {
    const raw = r.amount.trim().replace(/,/g, ""), d = r.dueDate.trim();
    if (!raw && !d) continue;
    if (!/^\d+(\.\d{1,2})?$/.test(raw) || cents(raw) <= 0) return { error: `Payment ${i + 1}: enter the amount.` };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { error: `Payment ${i + 1}: enter the planned payment date.` };
    if (d < today) return { error: `Payment ${i + 1}: the planned date is in the past.` };
    parts.push({ amount: toMoney(cents(raw)), dueDate: d });
  }
  if (!parts.length) return { error: "Add the payment schedule (at least one payment)." };
  if (parts.length > 3) return { error: "Use at most three payments." };
  const sum = parts.reduce((n, p) => n + cents(p.amount), 0);
  if (sum !== finalCents) return { error: `The payments add up to ${toMoney(sum)}, but the final refund is ${toMoney(finalCents)}.` };
  return { parts: parts.sort((a, b) => a.dueDate.localeCompare(b.dueDate)) };
}

// ---------- per-service cutoff ----------
export type Cutoff = "NONE" | "VISA_PROCESSING" | "VISA_ESTIMATE" | "VISA_DECISION";
export const CUTOFF_LABEL: Record<Cutoff, string> = {
  NONE: "No cutoff (only the refund period applies)",
  VISA_PROCESSING: "No refund once the application reaches Visa processing",
  VISA_ESTIMATE: "No refund once the expected visa date has been reached",
  VISA_DECISION: "No refund once the visa decision is recorded",
};

/** Why the service's cutoff refuses a refund now, or null when it allows one. */
export function cutoffBlock(cutoff: Cutoff | undefined, f: { stage: string; expectedVisaDate: string | null; visaRecorded: boolean }, today: string): string | null {
  if (!cutoff || cutoff === "NONE") return null;
  if (cutoff === "VISA_PROCESSING" && STAGES.indexOf(f.stage as (typeof STAGES)[number]) >= STAGES.indexOf("VISA_PROCESSING")) return "Under this service's refund policy, refunds can't be requested once the application has reached Visa processing.";
  if (cutoff === "VISA_ESTIMATE" && f.expectedVisaDate && today >= f.expectedVisaDate) return `Under this service's refund policy, refunds can't be requested from the expected visa date (${f.expectedVisaDate}).`;
  if ((cutoff === "VISA_DECISION" || cutoff === "VISA_ESTIMATE") && f.visaRecorded) return "Under this service's refund policy, refunds can't be requested once the visa decision is recorded.";
  return null;
}

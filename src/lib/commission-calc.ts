// Commission arithmetic (pure, unit-tested). Amounts are whole cents to avoid rounding errors.
export const cents = (v: string | number | null | undefined) => Math.round(Number(v ?? 0) * 100);
export const fromC = (c: number) => (c / 100).toFixed(2);

export const COMMISSION_STATUS = ["PENDING", "EARNED", "APPROVED", "PARTIALLY_PAID", "PAID", "ADJUSTED", "CANCELLED", "REVERSED"] as const;
export type CommissionStatus = (typeof COMMISSION_STATUS)[number];
export const STATUS_LABEL: Record<string, string> = {
  PENDING: "Pending approval", EARNED: "Approved / Earned", APPROVED: "Approved for payment", PARTIALLY_PAID: "Partially paid", PAID: "Paid", ADJUSTED: "Adjusted", CANCELLED: "Cancelled", REVERSED: "Reversed",
};
/** Records Finance may pay now (an adjustment is payable as soon as it's authorised). */
export const PAYABLE = ["APPROVED", "PARTIALLY_PAID", "ADJUSTED"];
const COUNTS_AS_EARNED = ["EARNED", "APPROVED", "PARTIALLY_PAID", "PAID"];

type Rec = { id: string; kind: string; status: string; amount: string; paidAmount: string; earnedOn: Date };

/** A consultant's commission account. Outstanding = earned + adjustments − paid. */
export function summarize(records: Omit<Rec, "id" | "earnedOn">[], payments: { amount: string }[]) {
  let earned = 0, adjustments = 0, pending = 0, payable = 0, cancelled = 0;
  for (const r of records) {
    const a = cents(r.amount);
    if (r.status === "CANCELLED") { cancelled += a; continue; }
    // A reversed commission no longer counts, except any part already paid (recovered through a deduction).
    if (r.status === "REVERSED") { cancelled += a - cents(r.paidAmount); earned += cents(r.paidAmount); continue; }
    if (r.kind === "ADJUSTMENT") adjustments += a;
    else if (r.status === "PENDING") pending += a;
    else if (COUNTS_AS_EARNED.includes(r.status)) earned += a;
    if (PAYABLE.includes(r.status)) payable += a - cents(r.paidAmount);
  }
  const paid = payments.reduce((n, p) => n + cents(p.amount), 0);
  return { earned, adjustments, pending, paid, outstanding: earned + adjustments - paid, payable, cancelled };
}

/**
 * Splits a payment over payable records: deductions (negative adjustments) are settled first, then the oldest
 * records are paid in full before the next. The amount can't exceed what is payable.
 */
export function allocate(records: Rec[], amountCents: number): { error: string } | { lines: { id: string; cents: number; settles: boolean }[] } {
  const open = records.filter((r) => PAYABLE.includes(r.status) && cents(r.amount) !== cents(r.paidAmount));
  const net = open.reduce((n, r) => n + cents(r.amount) - cents(r.paidAmount), 0);
  if (amountCents <= 0) return { error: "Enter the amount paid." };
  if (net <= 0) return { error: "Nothing is approved for payment for this consultant yet." };
  if (amountCents > net) return { error: `That's more than the approved, unpaid commission (${fromC(net)}).` };
  const lines: { id: string; cents: number; settles: boolean }[] = [];
  let budget = amountCents;
  for (const r of open.filter((x) => cents(x.amount) < 0)) {
    const rem = cents(r.amount) - cents(r.paidAmount); // negative
    lines.push({ id: r.id, cents: rem, settles: true });
    budget -= rem; // a deduction frees the same amount to pay others
  }
  for (const r of open.filter((x) => cents(x.amount) > 0).sort((a, b) => +a.earnedOn - +b.earnedOn)) {
    if (budget <= 0) break;
    const rem = cents(r.amount) - cents(r.paidAmount);
    const take = Math.min(rem, budget);
    lines.push({ id: r.id, cents: take, settles: take === rem });
    budget -= take;
  }
  return { lines };
}

/** Commission amounts are always RWF, written as "100,000 RWF". */
export const rwf = (v: string | number | null | undefined) => `${Number(v ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 })} RWF`;

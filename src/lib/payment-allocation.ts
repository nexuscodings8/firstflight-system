// How a payment recorded against an instalment is counted when Finance approves it (pure, unit-tested).
// The amount actually received is never forced to match: a part payment stays on its instalment, an overpayment
// carries on to the next unpaid instalments in order, and anything beyond the whole remaining fee is refused.

export type Balance = { index: number; due: number }; // cents still due on each instalment, in the invoice currency

/** Spreads `cents` over the instalments from `start` onwards. Returns the parts and what couldn't be placed. */
export function allocate(cents: number, balances: Balance[], start: number): { parts: { index: number; cents: number }[]; left: number } {
  let left = cents;
  const parts: { index: number; cents: number }[] = [];
  for (const b of [...balances].filter((x) => x.index >= start).sort((a, z) => a.index - z.index)) {
    if (left <= 0) break;
    const take = Math.min(left, Math.max(b.due, 0));
    if (take > 0) { parts.push({ index: b.index, cents: take }); left -= take; }
  }
  return { parts, left };
}

/** Splits the original amount in the same proportions as the parts (exact: the last part takes the remainder). */
export function splitOriginal(original: number, parts: number[]): number[] {
  const total = parts.reduce((n, p) => n + p, 0);
  if (!total) return parts.map(() => 0);
  let used = 0;
  return parts.map((p, i) => {
    if (i === parts.length - 1) return original - used;
    const v = Math.round((original * p) / total);
    used += v;
    return v;
  });
}

export const SUBMISSION_STATUS: Record<string, string> = { PENDING: "Pending approval", CORRECTION: "Correction required", APPROVED: "Approved", REJECTED: "Rejected" };

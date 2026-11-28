import "server-only";
import { getRefundPolicy } from "./settings";
import { refundEligibility } from "./refund-policy";
import { firstPaymentAt } from "./refunds";
import { cutoffBlock } from "./refund-calc";

const kigaliToday = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);

/** What the refund section of an application should offer right now (the server re-checks all of it on submit). */
export async function refundInfo(app: { service: string; stage: string; invoices: { payments: { paidAt: Date }[] }[]; visaEstimates?: { expectedDate: string }[]; caseFiles?: { kind: string }[] }) {
  const policy = await getRefundPolicy(app.service);
  const elig = refundEligibility(policy, firstPaymentAt(app.invoices));
  const cut = elig.state === "OPEN" ? cutoffBlock(policy.refundCutoff, { stage: app.stage, expectedVisaDate: app.visaEstimates?.[0]?.expectedDate ?? null, visaRecorded: !!app.caseFiles?.some((f) => f.kind === "VISA") }, kigaliToday()) : null;
  return { elig: { state: cut ? "CLOSED" : elig.state, text: cut ?? elig.text }, allowReapplication: policy.allowReapplication && elig.state !== "NO_PAYMENT", refundOpen: elig.state === "OPEN" && !cut, terms: policy.terms };
}
export type RefundInfo = Awaited<ReturnType<typeof refundInfo>>;

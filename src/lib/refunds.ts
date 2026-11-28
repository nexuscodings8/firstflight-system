// Refund and reapplication workflow: states, wording and the order of steps. Shared by client and staff screens.
// REFUND (controlled process): request → initial review (Finance/Admin) → accepted → client's signed refund form →
// final review → approved for payment (amount after deductions, schedule) → processing → completed.
// REAPPLICATION keeps its own flow: consultant review → Finance review → admin approval.
export const REFUND_STEPS = ["PENDING_INITIAL_REVIEW", "AWAITING_FORM", "FORM_SUBMITTED", "UNDER_FINAL_REVIEW", "APPROVED_FOR_PAYMENT", "PROCESSING", "COMPLETED"] as const;
export const REAPPLY_STEPS = ["SUBMITTED", "FINANCE_REVIEW", "ADMIN_APPROVAL", "COMPLETED"] as const;
export const REFUND_OPEN = ["PENDING_INITIAL_REVIEW", "AWAITING_FORM", "FORM_SUBMITTED", "UNDER_FINAL_REVIEW", "CORRECTION_REQUIRED", "APPROVED_FOR_PAYMENT", "PROCESSING"];
export const OPEN_STATES = ["SUBMITTED", "FINANCE_REVIEW", "ADMIN_APPROVAL", "APPROVED", ...REFUND_OPEN];
/** States where Finance or an administrator has the next move on a refund. */
export const REFUND_STAFF_TODO = ["PENDING_INITIAL_REVIEW", "FORM_SUBMITTED", "UNDER_FINAL_REVIEW", "APPROVED_FOR_PAYMENT", "PROCESSING"];
/** States where the client has the next move. */
export const REFUND_CLIENT_TODO = ["AWAITING_FORM", "CORRECTION_REQUIRED"];

export const STEP_LABEL: Record<string, string> = {
  // refunds (the client's statuses, as named in the policy)
  PENDING_INITIAL_REVIEW: "Request submitted · pending initial review", AWAITING_FORM: "Accepted · awaiting client refund form", FORM_SUBMITTED: "Refund form submitted",
  UNDER_FINAL_REVIEW: "Under final review", CORRECTION_REQUIRED: "Correction required", APPROVED_FOR_PAYMENT: "Refund approved for payment", PROCESSING: "Refund processing", COMPLETED: "Refund completed",
  // reapplications
  SUBMITTED: "Submitted: consultant review", FINANCE_REVIEW: "Finance review", ADMIN_APPROVAL: "Admin approval", APPROVED: "Approved", REJECTED: "Rejected",
};
export const STATE_BADGE: Record<string, [string, string]> = {
  PENDING_INITIAL_REVIEW: ["Pending initial review", "bg-amber-50 text-amber-800"],
  AWAITING_FORM: ["Accepted: awaiting client refund form", "bg-blue-50 text-brand"],
  FORM_SUBMITTED: ["Refund form submitted", "bg-amber-50 text-amber-800"],
  UNDER_FINAL_REVIEW: ["Under final review", "bg-amber-50 text-amber-800"],
  CORRECTION_REQUIRED: ["Correction required", "bg-red-50 text-red-700"],
  APPROVED_FOR_PAYMENT: ["Refund approved for payment", "bg-blue-50 text-brand"],
  PROCESSING: ["Refund processing", "bg-blue-50 text-brand"],
  SUBMITTED: ["Consultant review", "bg-amber-50 text-amber-800"],
  FINANCE_REVIEW: ["Finance review", "bg-amber-50 text-amber-800"],
  ADMIN_APPROVAL: ["Waiting for admin approval", "bg-amber-50 text-amber-800"],
  APPROVED: ["Approved: payment to be processed", "bg-blue-50 text-brand"],
  COMPLETED: ["Completed", "bg-emerald-50 text-emerald-700"],
  REJECTED: ["Rejected", "bg-slate-100 text-slate-600"],
};
export const KIND_LABEL: Record<string, string> = { REFUND: "Refund", REAPPLICATION: "Reapplication instead of a refund" };

/** Which steps a request goes through, and how far it got. A correction sends the request back to the form step. */
export function trackOf(r: { kind: string; state: string }) {
  const steps: readonly string[] = r.kind === "REAPPLICATION" ? REAPPLY_STEPS : REFUND_STEPS;
  const state = r.state === "CORRECTION_REQUIRED" ? "AWAITING_FORM" : r.state;
  const at = r.state === "REJECTED" ? -1 : steps.indexOf(state);
  return steps.map((st, i) => ({ step: st, label: r.state === "CORRECTION_REQUIRED" && st === "AWAITING_FORM" ? STEP_LABEL.CORRECTION_REQUIRED : STEP_LABEL[st], done: r.state === "COMPLETED" || (at >= 0 && i < at), current: i === at && r.state !== "COMPLETED" }));
}

/** The first approved payment on an application, which starts the refund period. */
export const firstPaymentAt = (invoices: { payments: { paidAt: Date }[] }[]) =>
  invoices.flatMap((i) => i.payments.map((p) => p.paidAt)).sort((a, b) => +a - +b)[0] ?? null;

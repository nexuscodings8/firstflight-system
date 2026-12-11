// Records of an existing client from before the platform (registered as "existing client"): which documents can
// exist at their stage, what is on file, and payment references. Old records are often incomplete, so everything
// here is optional at registration and can be added later without creating duplicates.
import { eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { STAGES } from "./format";

type Q = Pick<typeof db, "select">;
const at = (st: string) => STAGES.indexOf(st as (typeof STAGES)[number]);

export const NO_REFERENCE_NOTE = "No receipt or transaction number was available when this payment was recorded.";

/** Payment references are unique across approved payments and previous payments waiting for Finance. */
export async function referenceTaken(reference: string, q: Q = db) {
  const [a] = await q.select({ id: s.payments.id }).from(s.payments).where(eq(s.payments.reference, reference)).limit(1);
  if (a) return true;
  const [b] = await q.select({ id: s.historicalPayments.id }).from(s.historicalPayments).where(eq(s.historicalPayments.reference, reference)).limit(1);
  return !!b;
}

/** A reference for a previous payment recorded without one: FF-WA-2026-0001-PREV1, -PREV2, … */
export async function freeReference(q: Q, appReference: string) {
  for (let n = 1; n < 100; n++) {
    const r = `${appReference}-PREV${n}`;
    if (!(await referenceTaken(r, q))) return r;
  }
  return `${appReference}-PREV-${Date.now()}`;
}

export type RecordKind = "CONTRACT" | "OFFER_LETTER" | "VISA";
export const RECORD_LABEL: Record<RecordKind, string> = { CONTRACT: "Signed contract", OFFER_LETTER: "Offer letter", VISA: "Visa" };

/** Whether a record can exist for a client at this stage (a signed contract from Processing on, and so on). */
export function recordApplies(kind: RecordKind | "PAYMENT", stage: string, service: string) {
  if (kind === "PAYMENT") return at(stage) >= at("INITIAL_PAYMENT");
  if (kind === "CONTRACT") return at(stage) >= at("PROCESSING");
  if (kind === "OFFER_LETTER") return (service === "WORK" || service === "STUDY") && at(stage) >= at("VISA_PROCESSING");
  return at(stage) >= at("FINAL_COLLECTION");
}

export type RecordStatus = "AVAILABLE" | "NOT_UPLOADED" | "NOT_APPLICABLE" | "PENDING_VERIFICATION" | "REJECTED";
export const RECORD_STATUS_LABEL: Record<RecordStatus, string> = {
  AVAILABLE: "Available", NOT_UPLOADED: "Not yet uploaded", NOT_APPLICABLE: "Not applicable", PENDING_VERIFICATION: "Pending verification", REJECTED: "Rejected by Finance",
};

/** Status of each document for an existing client's application. */
export function documentStatuses(app: { stage: string; service: string; contracts: { kind: string }[]; caseFiles: { kind: string }[] }) {
  const has = (k: RecordKind) => k === "CONTRACT" ? app.contracts.some((c) => c.kind === "CONTRACT") : app.caseFiles.some((f) => f.kind === k);
  return (["CONTRACT", "OFFER_LETTER", "VISA"] as RecordKind[]).map((kind) => ({
    kind, label: RECORD_LABEL[kind],
    status: (has(kind) ? "AVAILABLE" : recordApplies(kind, app.stage, app.service) ? "NOT_UPLOADED" : "NOT_APPLICABLE") as RecordStatus,
  }));
}

/** Status of a previous payment: verified by Finance, waiting for Finance (with or without evidence), or rejected. */
export function paymentStatus(h: { status: string }): RecordStatus {
  return h.status === "VALIDATED" ? "AVAILABLE" : h.status === "REJECTED" ? "REJECTED" : "PENDING_VERIFICATION";
}

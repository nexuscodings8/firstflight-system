// The visa processing workflow (every visa category): its six stages, what each needs before the next one, and
// the checks on visa forms and outcomes. Pure and unit-tested; the server applies these on every change.
import type { VisaFormField, VisaOutcome } from "../db/schema";

export const VISA_STAGES = ["REQUEST", "DOCUMENTS", "FORM_COMPLETED", "APPOINTMENT", "EMBASSY", "DECISION"] as const;
export type VisaStage = (typeof VISA_STAGES)[number];
export const VISA_STAGE_LABEL: Record<VisaStage, string> = {
  REQUEST: "Service request", DOCUMENTS: "Documents checked", FORM_COMPLETED: "Visa form completed",
  APPOINTMENT: "Appointment and biometrics", EMBASSY: "Submitted to the embassy", DECISION: "Decision received",
};
/** The general stage kept alongside, so lists, filters and reports keep working for visa applications. */
export const GENERAL_STAGE: Record<VisaStage, "SUBMITTED" | "ELIGIBILITY_REVIEW" | "INITIAL_PAYMENT" | "PROCESSING" | "VISA_PROCESSING"> = {
  REQUEST: "SUBMITTED", DOCUMENTS: "ELIGIBILITY_REVIEW", FORM_COMPLETED: "INITIAL_PAYMENT", APPOINTMENT: "PROCESSING", EMBASSY: "VISA_PROCESSING", DECISION: "VISA_PROCESSING",
};
export const visaIdx = (s: string | null | undefined) => VISA_STAGES.indexOf((s ?? "") as VisaStage);
export const isVisaFlow = (a: { visaStage?: string | null }) => !!a.visaStage;

// ---------- payment conditions in the visa workflow ----------
/** When an instalment becomes payable, and the stage it holds back until it's paid (null: holds nothing back). */
export const VISA_CONDITIONS: { value: string; label: string; payableAt: VisaStage; holds: VisaStage | null }[] = [
  { value: "INITIAL", label: "Payable when invoiced; must be paid before Appointment and biometrics", payableAt: "FORM_COMPLETED", holds: "APPOINTMENT" },
  { value: "VSTAGE:APPOINTMENT", label: "Payable at Appointment and biometrics; must be paid before embassy submission", payableAt: "APPOINTMENT", holds: "EMBASSY" },
  { value: "VSTAGE:EMBASSY", label: "Payable at embassy submission (doesn't hold up the decision)", payableAt: "EMBASSY", holds: null },
  { value: "VSTAGE:DECISION", label: "Payable after the decision", payableAt: "DECISION", holds: null },
];
const condOf = (c: string | undefined) => VISA_CONDITIONS.find((x) => x.value === (c ?? "INITIAL"));
export const visaConditionOk = (c: string) => !!condOf(c);
export const visaConditionText = (c: string | undefined) => condOf(c)?.label ?? "Payable when invoiced";
/** Whether an instalment may be invoiced now (the schedule is confirmed and its stage reached). */
export const visaConditionMet = (c: string | undefined, stage: string | null) => { const x = condOf(c); return !!x && visaIdx(stage) >= visaIdx(x.payableAt); };

export type VisaRow = { label: string; condition?: string; paid: boolean; historical?: boolean };
/** Why the application can't enter `target` because of unpaid instalments, or null. Only approved payments count. */
export function visaPaymentBlock(target: VisaStage, rows: VisaRow[] | null, confirmed: boolean): string | null {
  const t = visaIdx(target);
  if (t < visaIdx("APPOINTMENT")) return null;
  if (!rows || !confirmed) return "Finance hasn't set the invoice and payment terms for this visa application yet.";
  for (const [i, r] of rows.entries()) {
    const holds = condOf(r.condition)?.holds;
    if (r.paid || !holds || t < visaIdx(holds)) continue;
    return `Instalment ${i + 1} (${r.label}) must be paid and approved by Finance first.`;
  }
  return null;
}

/** A schedule for a visa-workflow application: the first instalment is billed straight away. */
export function visaScheduleProblem(conditions: string[]): string | null {
  for (const [i, c] of conditions.entries()) if (!visaConditionOk(c)) return `Instalment ${i + 1}: choose when it becomes payable.`;
  if (conditions[0] !== "INITIAL") return "The first instalment is always payable when invoiced.";
  return null;
}

// ---------- documents ----------
type Item = { mandatory: boolean; state: string };
/** All required documents confirmed valid (optional ones may be left out, but not left invalid). */
export const documentsValid = (items: Item[]) => items.filter((c) => c.mandatory).every((c) => c.state === "VERIFIED") && !items.some((c) => !c.mandatory && c.state === "REJECTED");
export const DOC_STATE_VISA: Record<string, string> = { PENDING: "Missing", REQUESTED: "Missing (requested)", UPLOADED: "Uploaded, to check", VERIFIED: "Valid", REJECTED: "Invalid" };

// ---------- forms ----------
/** The form for a category and destination: one for that country beats one for every destination; newest wins. */
export function pickForm<T extends { categoryId: string; destinationIso: string | null; active: boolean; updatedAt: Date }>(forms: T[], categoryId: string, destinationIso: string): T | null {
  const ok = forms.filter((f) => f.active && f.categoryId === categoryId && (f.destinationIso === null || f.destinationIso === destinationIso));
  return ok.sort((a, b) => (a.destinationIso ? 0 : 1) - (b.destinationIso ? 0 : 1) || +b.updatedAt - +a.updatedAt)[0] ?? null;
}

export const FIELD_TYPES: Record<VisaFormField["type"], string> = { text: "Short answer", textarea: "Long answer", date: "Date", select: "Choice", yesno: "Yes / No", file: "File upload" };
export const fieldKey = (label: string, i: number) => `f${i + 1}_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30)}`;

/** Checks the fields Admin defined for a form. */
export function formFieldsProblem(fields: VisaFormField[]): string | null {
  if (!fields.length) return "Add at least one question to the form.";
  if (fields.length > 30) return "A form can have at most 30 questions.";
  for (const [i, f] of fields.entries()) {
    if (f.label.trim().length < 2) return `Question ${i + 1} needs a label.`;
    if (!FIELD_TYPES[f.type]) return `Question ${i + 1}: choose its type.`;
    if (f.type === "select" && (f.options?.length ?? 0) < 2) return `Question ${i + 1} ("${f.label}"): give at least two choices, separated by commas.`;
  }
  if (new Set(fields.map((f) => f.key)).size !== fields.length) return "Two questions have the same key.";
  return null;
}

/** Checks a client's answers against the form (files are checked separately). Returns an error or null. */
export function answersProblem(fields: VisaFormField[], answers: Record<string, string>, files: Record<string, unknown>): string | null {
  for (const f of fields) {
    const v = (answers[f.key] ?? "").trim();
    if (f.type === "file") { if (f.required && !files[f.key]) return `Attach "${f.label}".`; continue; }
    if (f.required && !v) return `Answer "${f.label}".`;
    if (!v) continue;
    if (f.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) return `"${f.label}": enter a date.`;
    if (f.type === "select" && !f.options?.includes(v)) return `"${f.label}": choose one of the options.`;
    if (f.type === "yesno" && v !== "Yes" && v !== "No") return `"${f.label}": answer Yes or No.`;
    if (v.length > (f.type === "textarea" ? 4000 : 300)) return `"${f.label}" is too long.`;
  }
  return null;
}

// ---------- outcomes ----------
export const OUTCOME_RESULTS = ["APPROVED", "REJECTED", "WITHDRAWN", "OTHER"] as const;
export const RESULT_TEXT: Record<VisaOutcome["result"], string> = { APPROVED: "visa granted: the application is completed", REJECTED: "visa refused: the application closes as unsuccessful", WITHDRAWN: "withdrawn: the application closes", OTHER: "recorded; the application stays open for a final outcome" };
/** "Approved = APPROVED" lines → outcomes. Needs one APPROVED and one REJECTED outcome. */
export function parseOutcomes(text: string): VisaOutcome[] | string {
  const out: VisaOutcome[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const [label, result = "OTHER"] = line.split("=").map((x) => x.trim());
    const r = result.toUpperCase();
    if (label.length < 2) return `"${line}": give the outcome a name.`;
    if (!(OUTCOME_RESULTS as readonly string[]).includes(r)) return `"${line}": the result must be APPROVED, REJECTED, WITHDRAWN or OTHER.`;
    if (out.some((o) => o.label.toLowerCase() === label.toLowerCase())) return `"${label}" is listed twice.`;
    out.push({ label: label.slice(0, 60), result: r as VisaOutcome["result"] });
  }
  if (!out.some((o) => o.result === "APPROVED") || !out.some((o) => o.result === "REJECTED")) return "Keep at least one APPROVED and one REJECTED outcome.";
  return out;
}
export const outcomesText = (o: VisaOutcome[]) => o.map((x) => `${x.label} = ${x.result}`).join("\n");

export const REQUIREMENT_TEXT: Record<string, string> = { REQUIRED: "Required", OPTIONAL: "Only if the embassy asks", NOT_REQUIRED: "Not required" };
/** Who may mark an appointment or biometrics "Not required" for this case. */
export const canSkip = (requirement: string, role: string) => requirement !== "REQUIRED" || role === "ADMIN";

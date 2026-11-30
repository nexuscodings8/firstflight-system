import { describe, expect, it } from "vitest";
import { allocate, splitOriginal } from "../../src/lib/payment-allocation";
import { answersProblem, canSkip, documentsValid, formFieldsProblem, parseOutcomes, pickForm, visaConditionMet, visaPaymentBlock, visaScheduleProblem } from "../../src/lib/visa-flow";
import type { VisaFormField } from "../../src/db/schema";

describe("visa workflow rules", () => {
  it("issues the form only when every required document is valid", () => {
    expect(documentsValid([{ mandatory: true, state: "VERIFIED" }, { mandatory: false, state: "PENDING" }])).toBe(true);
    expect(documentsValid([{ mandatory: true, state: "VERIFIED" }, { mandatory: true, state: "UPLOADED" }])).toBe(false);
    expect(documentsValid([{ mandatory: true, state: "REJECTED" }])).toBe(false);
    expect(documentsValid([{ mandatory: true, state: "VERIFIED" }, { mandatory: false, state: "REJECTED" }])).toBe(false); // invalid optional document
  });
  it("picks the form for the destination before the form for every destination", () => {
    const d = new Date("2026-01-01"), later = new Date("2026-02-01");
    const forms = [{ id: "all", categoryId: "c", destinationIso: null, active: true, updatedAt: later }, { id: "gb", categoryId: "c", destinationIso: "GB", active: true, updatedAt: d }, { id: "off", categoryId: "c", destinationIso: "CA", active: false, updatedAt: later }];
    expect(pickForm(forms, "c", "GB")?.id).toBe("gb");
    expect(pickForm(forms, "c", "CA")?.id).toBe("all"); // the CA form is inactive
    expect(pickForm(forms, "x", "GB")).toBeNull();
  });
  it("holds Appointment and biometrics until the required instalments are paid (approved)", () => {
    const rows = [{ label: "Deposit", condition: "INITIAL", paid: false }, { label: "Balance", condition: "VSTAGE:APPOINTMENT", paid: false }];
    expect(visaPaymentBlock("APPOINTMENT", rows, true)).toMatch(/Instalment 1/);
    expect(visaPaymentBlock("APPOINTMENT", [{ ...rows[0], paid: true }, rows[1]], true)).toBeNull();
    expect(visaPaymentBlock("EMBASSY", [{ ...rows[0], paid: true }, rows[1]], true)).toMatch(/Instalment 2/);
    expect(visaPaymentBlock("APPOINTMENT", rows, false)).toMatch(/hasn't set the invoice/);
    expect(visaPaymentBlock("DOCUMENTS", rows, false)).toBeNull();
    expect(visaPaymentBlock("DECISION", [{ label: "Fee", condition: "INITIAL", paid: true }, { label: "After", condition: "VSTAGE:EMBASSY", paid: false }], true)).toBeNull(); // doesn't hold the decision
  });
  it("invoices instalments at their visa stage", () => {
    expect(visaConditionMet("INITIAL", "FORM_COMPLETED")).toBe(true);
    expect(visaConditionMet("INITIAL", "DOCUMENTS")).toBe(false);
    expect(visaConditionMet("VSTAGE:APPOINTMENT", "FORM_COMPLETED")).toBe(false);
    expect(visaConditionMet("VSTAGE:APPOINTMENT", "EMBASSY")).toBe(true);
    expect(visaScheduleProblem(["VSTAGE:APPOINTMENT"])).toMatch(/first instalment/);
    expect(visaScheduleProblem(["INITIAL", "STAGE:PROCESSING"])).toMatch(/Instalment 2/);
    expect(visaScheduleProblem(["INITIAL", "VSTAGE:EMBASSY"])).toBeNull();
  });
  it("checks admin forms and client answers", () => {
    const f: VisaFormField[] = [{ key: "a", label: "Name", type: "text", required: true }, { key: "b", label: "Travel date", type: "date", required: true }, { key: "c", label: "Funding", type: "select", required: false, options: ["Me", "Host"] }, { key: "d", label: "Declaration", type: "file", required: true }];
    expect(formFieldsProblem(f)).toBeNull();
    expect(formFieldsProblem([])).toMatch(/at least one/);
    expect(formFieldsProblem([{ key: "x", label: "Pick", type: "select", required: true, options: ["One"] }])).toMatch(/two choices/);
    expect(answersProblem(f, { a: "Ann", b: "2027-01-02", c: "Me" }, { d: {} })).toBeNull();
    expect(answersProblem(f, { a: "", b: "2027-01-02" }, { d: {} })).toMatch(/Name/);
    expect(answersProblem(f, { a: "Ann", b: "soon" }, { d: {} })).toMatch(/date/);
    expect(answersProblem(f, { a: "Ann", b: "2027-01-02", c: "Bank" }, { d: {} })).toMatch(/options/);
    expect(answersProblem(f, { a: "Ann", b: "2027-01-02" }, {})).toMatch(/Attach "Declaration"/);
  });
  it("reads decision outcomes and who may skip an appointment", () => {
    expect(parseOutcomes("Approved = APPROVED\nRefused = REJECTED\nMore documents = OTHER")).toEqual([{ label: "Approved", result: "APPROVED" }, { label: "Refused", result: "REJECTED" }, { label: "More documents", result: "OTHER" }]);
    expect(parseOutcomes("Approved = APPROVED")).toMatch(/REJECTED/);
    expect(parseOutcomes("Approved = YES\nNo = REJECTED")).toMatch(/must be APPROVED/);
    expect(canSkip("REQUIRED", "CONSULTANT")).toBe(false);
    expect(canSkip("REQUIRED", "ADMIN")).toBe(true);
    expect(canSkip("OPTIONAL", "CONSULTANT")).toBe(true);
  });
});

describe("consultant payment allocation", () => {
  const bal = [{ index: 0, due: 30000 }, { index: 1, due: 30000 }, { index: 2, due: 30000 }];
  it("keeps a part payment on its instalment", () => {
    expect(allocate(10000, bal, 1)).toEqual({ parts: [{ index: 1, cents: 10000 }], left: 0 });
  });
  it("carries an overpayment on to the next unpaid instalments", () => {
    expect(allocate(45000, bal, 0)).toEqual({ parts: [{ index: 0, cents: 30000 }, { index: 1, cents: 15000 }], left: 0 });
    expect(allocate(45000, [{ index: 0, due: 0 }, ...bal.slice(1)], 0).parts[0]).toEqual({ index: 1, cents: 30000 });
  });
  it("never counts more than the remaining fee", () => {
    expect(allocate(70000, bal, 1).left).toBe(10000);
  });
  it("splits the original amount exactly in the same proportions", () => {
    const parts = splitOriginal(20000, [30000, 15000]);
    expect(parts.reduce((n, p) => n + p, 0)).toBe(20000);
    expect(parts).toEqual([13333, 6667]);
    expect(splitOriginal(100, [1])).toEqual([100]);
  });
});

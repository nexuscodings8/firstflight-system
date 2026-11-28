import { describe, expect, it } from "vitest";
import { applyDeductions, cutoffBlock, mainCurrency, refundableTotal, validateSchedule } from "@/lib/refund-calc";
import { OPEN_STATES, trackOf } from "@/lib/refunds";
import { optionStatus, afterCompletion } from "@/lib/refund-policy";
import { closedWhy } from "@/lib/app-status";

describe("refundable amount", () => {
  it("counts only approved payments, in the main currency, minus refunds already paid", () => {
    const pays = [{ amount: "500.00", currency: "USD" }, { amount: "250.50", currency: "USD" }, { amount: "10000", currency: "RWF" }];
    expect(mainCurrency(pays)).toBe("RWF"); // by amount; the app's plan normally has one currency
    expect(refundableTotal(pays, [], "USD")).toBe(75050);
    expect(refundableTotal(pays, [{ amount: "50.50", currency: "USD" }], "USD")).toBe(70000);
    expect(refundableTotal([], [], "USD")).toBe(0);
    expect(refundableTotal([{ amount: "100", currency: "USD" }], [{ amount: "200", currency: "USD" }], "USD")).toBe(0);
  });
});

describe("deductions", () => {
  it("records each deduction with its reason and computes the final amount", () => {
    const r = applyDeductions(100000, [{ reason: "Visa fee already paid", amount: "150" }, { reason: "Admin cost", amount: "49.50" }, { reason: "", amount: "" }]);
    expect(r).toEqual({ deductions: [{ reason: "Visa fee already paid", amount: "150.00" }, { reason: "Admin cost", amount: "49.50" }], totalCents: 19950, finalCents: 80050 });
  });
  it("needs a reason and a valid amount, and can't exceed what was paid", () => {
    expect(applyDeductions(1000, [{ reason: "", amount: "5" }])).toHaveProperty("error");
    expect(applyDeductions(1000, [{ reason: "Fees", amount: "abc" }])).toHaveProperty("error");
    expect(applyDeductions(1000, [{ reason: "Fees", amount: "20" }])).toHaveProperty("error");
    expect(applyDeductions(1000, [{ reason: "Fees", amount: "10" }])).toHaveProperty("error"); // nothing left
  });
  it("allows no deductions", () => { expect(applyDeductions(5000, [])).toEqual({ deductions: [], totalCents: 0, finalCents: 5000 }); });
});

describe("payment schedule", () => {
  it("must add up exactly to the final amount, with dates not in the past", () => {
    expect(validateSchedule(80050, [{ amount: "400", dueDate: "2026-12-05" }, { amount: "400.50", dueDate: "2026-12-01" }], "2026-11-28")).toEqual({ parts: [{ amount: "400.50", dueDate: "2026-12-01" }, { amount: "400.00", dueDate: "2026-12-05" }] });
    expect(validateSchedule(80050, [{ amount: "800", dueDate: "2026-12-05" }], "2026-11-28")).toHaveProperty("error");
    expect(validateSchedule(80000, [{ amount: "800", dueDate: "2026-11-01" }], "2026-11-28")).toHaveProperty("error");
    expect(validateSchedule(80000, [], "2026-11-28")).toHaveProperty("error");
  });
});

describe("service cutoff", () => {
  const today = "2026-11-28";
  it("follows the configured visa milestone", () => {
    expect(cutoffBlock("NONE", { stage: "FINAL_COLLECTION", expectedVisaDate: null, visaRecorded: true }, today)).toBeNull();
    expect(cutoffBlock("VISA_PROCESSING", { stage: "GETTING_OFFER", expectedVisaDate: null, visaRecorded: false }, today)).toBeNull();
    expect(cutoffBlock("VISA_PROCESSING", { stage: "VISA_PROCESSING", expectedVisaDate: null, visaRecorded: false }, today)).toMatch(/Visa processing/);
    expect(cutoffBlock("VISA_ESTIMATE", { stage: "VISA_PROCESSING", expectedVisaDate: "2026-12-10", visaRecorded: false }, today)).toBeNull();
    expect(cutoffBlock("VISA_ESTIMATE", { stage: "VISA_PROCESSING", expectedVisaDate: "2026-11-28", visaRecorded: false }, today)).toMatch(/expected visa date/);
    expect(cutoffBlock("VISA_DECISION", { stage: "VISA_PROCESSING", expectedVisaDate: null, visaRecorded: true }, today)).toMatch(/visa decision/);
  });
});

describe("refund states", () => {
  it("tracks the controlled process, with corrections going back to the form step", () => {
    expect(trackOf({ kind: "REFUND", state: "PENDING_INITIAL_REVIEW" })[0].current).toBe(true);
    const c = trackOf({ kind: "REFUND", state: "CORRECTION_REQUIRED" });
    expect(c[1]).toMatchObject({ current: true, label: "Correction required" });
    expect(trackOf({ kind: "REFUND", state: "COMPLETED" }).every((x) => x.done)).toBe(true);
    for (const st of ["PENDING_INITIAL_REVIEW", "AWAITING_FORM", "FORM_SUBMITTED", "UNDER_FINAL_REVIEW", "CORRECTION_REQUIRED", "APPROVED_FOR_PAYMENT", "PROCESSING"]) expect(OPEN_STATES).toContain(st);
    expect(OPEN_STATES).not.toContain("REJECTED");
  });
  it("after completion, an accepted refund counts as approved and blocks a second one", () => {
    const done = new Date("2026-01-01"), w = afterCompletion(done, 0, new Date("2026-03-01"));
    expect(optionStatus("REFUND", done, w, [{ kind: "REFUND", state: "AWAITING_FORM", createdAt: new Date("2026-02-01") }])).toEqual({ status: "APPROVED", canSubmit: false });
    expect(optionStatus("REAPPLICATION", done, w, [{ kind: "REFUND", state: "PENDING_INITIAL_REVIEW", createdAt: new Date("2026-02-01") }]).status).toBe("BLOCKED");
  });
  it("explains a suspension", () => { expect(closedWhy("ON_HOLD")).toMatch(/Temporarily Suspended/); expect(closedWhy("WITHDRAWN")).toBe("This application is closed."); });
});

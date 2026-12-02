import { describe, expect, it } from "vitest";
import { allocate, summarize } from "@/lib/commission-calc";
import { passwordProblem } from "@/lib/password";
import { homeFor, loginFor } from "@/lib/permissions";

const d = (n: number) => new Date(2026, 0, n);
const rec = (id: string, kind: string, status: string, amount: string, paidAmount = "0", day = 1) => ({ id, kind, status, amount, paidAmount, earnedOn: d(day) });

describe("commission account", () => {
  it("earned counts verified services, pending is separate, outstanding = earned + adjustments − paid", () => {
    const a = summarize([
      rec("a", "SERVICE", "PENDING", "20000"), rec("b", "SERVICE", "EARNED", "20000"), rec("c", "SERVICE", "APPROVED", "20000"),
      rec("d", "SERVICE", "PAID", "20000", "20000"), rec("e", "ADJUSTMENT", "ADJUSTED", "-5000"), rec("f", "SERVICE", "CANCELLED", "20000"),
    ], [{ amount: "20000" }]);
    expect(a).toMatchObject({ earned: 6_000_000, pending: 2_000_000, adjustments: -500_000, paid: 2_000_000, outstanding: 3_500_000, payable: 1_500_000, cancelled: 2_000_000 });
  });
});

describe("reversed commissions", () => {
  it("a reversed commission no longer counts as earned, except what was already paid (recovered by a deduction)", () => {
    const unpaid = summarize([rec("r", "SERVICE", "REVERSED", "20000")], []);
    expect(unpaid).toMatchObject({ earned: 0, outstanding: 0, cancelled: 2_000_000, payable: 0 });
    const paid = summarize([rec("r", "SERVICE", "REVERSED", "20000", "20000"), rec("x", "ADJUSTMENT", "ADJUSTED", "-20000")], [{ amount: "20000" }]);
    expect(paid).toMatchObject({ earned: 2_000_000, adjustments: -2_000_000, paid: 2_000_000, outstanding: -2_000_000 });
  });
  it("a reversed record is never paid again", () => {
    expect(allocate([rec("r", "SERVICE", "REVERSED", "20000")], 100)).toHaveProperty("error");
  });
});

describe("commission payment allocation", () => {
  const recs = [rec("old", "SERVICE", "APPROVED", "20000", "0", 1), rec("new", "SERVICE", "APPROVED", "20000", "0", 5), rec("ded", "ADJUSTMENT", "ADJUSTED", "-5000", "0", 3), rec("earned", "SERVICE", "EARNED", "20000")];
  it("settles deductions first, then the oldest record, partial on the next", () => {
    const r = allocate(recs, 2_500_000);
    expect(r).toEqual({ lines: [{ id: "ded", cents: -500_000, settles: true }, { id: "old", cents: 2_000_000, settles: true }, { id: "new", cents: 1_000_000, settles: false }] });
  });
  it("can't pay more than approved and unpaid (earned-but-not-approved doesn't count)", () => {
    expect(allocate(recs, 3_500_001)).toHaveProperty("error");
    expect(allocate(recs, 3_500_000)).toHaveProperty("lines");
    expect(allocate(recs, 0)).toHaveProperty("error");
    expect(allocate([rec("x", "SERVICE", "EARNED", "20000")], 100)).toHaveProperty("error");
  });
  it("continues a partially paid record", () => {
    expect(allocate([rec("p", "SERVICE", "PARTIALLY_PAID", "20000", "15000")], 500_000)).toEqual({ lines: [{ id: "p", cents: 500_000, settles: true }] });
  });
});

describe("passwords and portals", () => {
  it("needs matching, strong passwords", () => {
    expect(passwordProblem("Short1", "Short1")).toMatch(/10 characters/);
    expect(passwordProblem("onlyletterspassword", "onlyletterspassword")).toMatch(/letters and numbers/);
    expect(passwordProblem("Grace-2026-pass", "Grace-2026-pas")).toMatch(/don't match/);
    expect(passwordProblem("graceinga2026", "graceinga2026", "graceinga@example.com")).toMatch(/email/);
    expect(passwordProblem("Grace-Pass-2026!", "Grace-Pass-2026!", "grace@example.com")).toMatch(/email/);
    expect(passwordProblem("Sunrise-Path-2026!", "Sunrise-Path-2026!", "grace@example.com")).toBeNull();
  });
  it("sends each role to its own portal", () => {
    expect(homeFor("CLIENT")).toBe("/portal");
    expect(homeFor("CONSULTANT")).toBe("/staff");
    expect(homeFor("CONTENT_MANAGER")).toBe("/staff/content");
    expect(loginFor("/staff/commissions")).toBe("/staff/login");
    expect(loginFor("/portal")).toBe("/login");
  });
});

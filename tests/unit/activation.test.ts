import { describe, expect, it } from "vitest";
import { canResend, portalStatus } from "../../src/lib/activation-status";

const now = new Date("2026-12-01T10:00:00Z");
const tok = (o: Partial<NonNullable<Parameters<typeof portalStatus>[1]>> = {}) => ({ createdAt: new Date("2026-11-30T10:00:00Z"), expiresAt: new Date("2026-12-07T10:00:00Z"), usedAt: null, supersededAt: null, emailStatus: "SENT", emailError: null, emailedAt: new Date("2026-11-30T10:00:00Z"), ...o });

describe("client portal activation status", () => {
  it("activated accounts are activated, whatever their links", () => {
    expect(portalStatus(new Date(), tok({ emailStatus: "FAILED" }), now)).toBe("ACTIVATED");
    expect(canResend("ACTIVATED")).toBe(false);
  });
  it("registered with no email yet, sent and awaiting, failed, expired", () => {
    expect(portalStatus(null, null, now)).toBe("REGISTERED");
    expect(portalStatus(null, tok(), now)).toBe("AWAITING");
    expect(portalStatus(null, tok({ emailStatus: "FAILED", emailError: "timeout" }), now)).toBe("EMAIL_FAILED");
    expect(portalStatus(null, tok({ emailStatus: "SKIPPED" }), now)).toBe("EMAIL_FAILED");
    expect(portalStatus(null, tok({ expiresAt: new Date("2026-12-01T09:00:00Z") }), now)).toBe("EXPIRED");
    expect(portalStatus(null, tok({ supersededAt: now, usedAt: now }), now)).toBe("EXPIRED");
    expect(canResend("EXPIRED") && canResend("EMAIL_FAILED") && canResend("REGISTERED")).toBe(true);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {}, schema: {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
import { safeNext } from "@/lib/safe-next";
import { passwordProblem } from "@/lib/password";
const { isLiveSite } = await import("@/lib/demo-accounts");

describe("sign-in redirects stay on this site", () => {
  it("keeps ordinary in-site paths", () => {
    for (const p of ["/portal", "/portal/applications/abc?x=1#invoices", "/staff/finance?show=all"]) expect(safeNext(p)).toBe(p);
  });
  it("refuses other sites, including tricks browsers turn into //other-site", () => {
    for (const p of ["//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/ /evil.example", "https://evil.example", "javascript:alert(1)", "evil.example", "", null, 5, "/" + "a".repeat(600)])
      expect(safeNext(p)).toBeNull();
  });
});

describe("live site detection (demo accounts are blocked only there)", () => {
  const was = process.env.APP_URL;
  afterEach(() => { if (was === undefined) delete process.env.APP_URL; else process.env.APP_URL = was; });
  it("is the live site only for a public https address", () => {
    for (const [u, live] of [["https://firstflightltd.com", true], ["https://www.firstflightltd.com/", true], ["http://firstflightltd.com", false], ["http://localhost:3000", false], ["https://localhost:3000", false], ["https://127.0.0.1", false], ["", false]] as const) {
      process.env.APP_URL = u;
      expect(isLiveSite(), u).toBe(live);
    }
  });
});

describe("password rules apply when changing a password too", () => {
  it("needs letters and numbers, 10+ characters, not common, not the email", () => {
    expect(passwordProblem("abcdefghij", "abcdefghij")).toMatch(/letters and numbers/);
    expect(passwordProblem("short1", "short1")).toMatch(/10 characters/);
    expect(passwordProblem("password123", "password123")).toMatch(/too easy/);
    expect(passwordProblem("aline.uwase2026", "aline.uwase2026", "aline.uwase@example.test")).toMatch(/email address/);
    expect(passwordProblem("Tr4vel-Kigali-77", "Tr4vel-Kigali-77")).toBeNull();
  });
});

describe("visitor address behind the hosting's proxies", async () => {
  const { visitorAddress } = await import("@/lib/rate-limit");
  it("uses the first internet address from the right, skipping internal proxies", () => {
    expect(visitorAddress("203.0.113.9")).toBe("203.0.113.9");
    expect(visitorAddress("1.2.3.4, 203.0.113.9, 127.0.0.1")).toBe("203.0.113.9"); // 1.2.3.4 was typed by the visitor
    expect(visitorAddress("203.0.113.9, 10.0.0.5")).toBe("203.0.113.9");
    expect(visitorAddress("::ffff:198.51.100.7, ::1")).toBe("::ffff:198.51.100.7");
  });
  it("is unknown when only this machine or private networks are seen (no shared counter for everybody)", () => {
    for (const x of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "10.1.2.3, 192.168.0.4", "172.20.0.1", "", null]) expect(visitorAddress(x)).toBeNull();
  });
});

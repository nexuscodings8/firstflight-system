import { afterEach, describe, expect, it, vi } from "vitest";
import { addressOf, deliver, departmentSender } from "../../src/lib/mailer";

const KEYS = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM", "RESEND_API_KEY", ...["FINANCE", "ADMIN"].flatMap((d) => ["SMTP_USER", "SMTP_PASS", "EMAIL_FROM", "SMTP_HOST", "REPLY_TO"].map((k) => `${d}_${k}`))];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const set = (v: Record<string, string>) => { for (const k of KEYS) delete process.env[k]; Object.assign(process.env, v); };
afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } vi.restoreAllMocks(); });

describe("department senders", () => {
  it("reads the address out of a display name", () => {
    expect(addressOf("FIRST FLIGHT LTD Finance <Finance@FirstFlightLtd.com>")).toBe("finance@firstflightltd.com");
    expect(addressOf("admin@firstflightltd.com")).toBe("admin@firstflightltd.com");
  });
  it("a department needs its own mailbox login: it never borrows the company sender", async () => {
    set({ SMTP_HOST: "localhost", SMTP_USER: "consultancy@firstflightltd.com", SMTP_PASS: "x", EMAIL_FROM: "FIRST FLIGHT <consultancy@firstflightltd.com>" });
    expect(departmentSender("GENERAL").ready).toBe(true);
    const f = departmentSender("FINANCE");
    expect(f.ready).toBe(false);
    expect(f.missing).toEqual(["FINANCE_SMTP_USER", "FINANCE_SMTP_PASS", "FINANCE_EMAIL_FROM"]);
    const r = await deliver({ to: "a@b.test", subject: "s", html: "", text: "" }, "FINANCE");
    expect(r.status).toBe("SKIPPED");
    expect(r.error).toMatch(/Finance Department email account is not set up/);
  });
  it("uses the shared mail server, its own login, and replies to itself unless told otherwise", () => {
    set({ SMTP_HOST: "localhost", FINANCE_SMTP_USER: "finance@firstflightltd.com", FINANCE_SMTP_PASS: "x", FINANCE_EMAIL_FROM: "FIRST FLIGHT LTD Finance <finance@firstflightltd.com>" });
    expect(departmentSender("FINANCE")).toMatchObject({ ready: true, address: "finance@firstflightltd.com", replyTo: "finance@firstflightltd.com", mismatch: false, missing: [] });
    expect(departmentSender("GENERAL").ready).toBe(false); // the company sender is configured separately (EMAIL_FROM)
    process.env.FINANCE_REPLY_TO = "accounts@firstflightltd.com";
    expect(departmentSender("FINANCE").replyTo).toBe("accounts@firstflightltd.com");
  });
  it("warns when the sending address isn't the mailbox that logs in", () => {
    set({ SMTP_HOST: "localhost", ADMIN_SMTP_USER: "consultancy@firstflightltd.com", ADMIN_SMTP_PASS: "x", ADMIN_EMAIL_FROM: "admin@firstflightltd.com" });
    expect(departmentSender("ADMIN").mismatch).toBe(true);
  });
  it("never exposes the password", () => {
    set({ SMTP_HOST: "localhost", ADMIN_SMTP_USER: "admin@firstflightltd.com", ADMIN_SMTP_PASS: "very-secret", ADMIN_EMAIL_FROM: "admin@firstflightltd.com" });
    expect(JSON.stringify(departmentSender("ADMIN"))).not.toContain("very-secret");
  });
});

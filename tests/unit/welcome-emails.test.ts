import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {}, schema: {} }));
vi.mock("../../src/lib/mailer", () => ({ deliver: vi.fn() }));
const { render, absolute, supportLines, DEFAULT_EMAIL, STAFF_PLACEHOLDERS, CLIENT_PLACEHOLDERS } = await import("../../src/lib/email-settings");
const { emailHtml } = await import("../../src/lib/email");
const { staffInviteStatus } = await import("../../src/lib/activation-status");

const contacts = { phones: ["+250 792 881 863"], email: "help@example.test", whatsapp: [{ label: "Support", number: "250792881863" }], address: "Kigali", mapsUrl: "", hours: "Mon–Fri 8–17", addressConfirmed: true };

describe("email templates", () => {
  it("fills placeholders, tolerates spaces and leaves unknown ones visible", () => {
    expect(render("Hi {{name}}, {{ employee_number }} / {{nope}}", { name: "Aline", employee_number: "FF-EMP-0007" })).toBe("Hi Aline, FF-EMP-0007 / {{nope}}");
  });
  it("default templates use only the placeholders they declare, and include the links they need", () => {
    const used = (t: string) => [...t.matchAll(/\{\{\s*([a-z_]+)\s*\}\}/g)].map((m) => m[1]);
    expect(used(DEFAULT_EMAIL.staffWelcomeSubject + DEFAULT_EMAIL.staffWelcomeBody).every((k) => (STAFF_PLACEHOLDERS as readonly string[]).includes(k))).toBe(true);
    expect(used(DEFAULT_EMAIL.clientWelcomeSubject + DEFAULT_EMAIL.clientWelcomeBody).every((k) => (CLIENT_PLACEHOLDERS as readonly string[]).includes(k))).toBe(true);
    expect(DEFAULT_EMAIL.staffWelcomeBody).toContain("{{activation_link}}");
    expect(DEFAULT_EMAIL.clientWelcomeSubject).toBe("Welcome to FIRST FLIGHT LTD – Continue Your Application");
    expect([...STAFF_PLACEHOLDERS, ...CLIENT_PLACEHOLDERS].some((k) => k.includes("password"))).toBe(false); // no way to put a password in an email
  });
  it("makes site paths absolute and keeps full addresses", () => {
    expect(absolute("https://firstflightltd.com", "/login")).toBe("https://firstflightltd.com/login");
    expect(absolute("https://firstflightltd.com", "portal/new")).toBe("https://firstflightltd.com/portal/new");
    expect(absolute("https://firstflightltd.com", "https://other.example/x")).toBe("https://other.example/x");
  });
});

describe("branded email", () => {
  const html = emailHtml({ body: "Hello <b>you</b>\nOpen https://firstflightltd.com/login", url: "https://firstflightltd.com/activate?token=abc", button: "Create my password", logo: "https://firstflightltd.com/logo-full.png", contacts });
  it("escapes the text, links addresses, shows the logo, button and clickable contacts", () => {
    expect(html).toContain("Hello &lt;b&gt;you&lt;/b&gt;");
    expect(html).toContain('<a href="https://firstflightltd.com/login"');
    expect(html).toContain('src="https://firstflightltd.com/logo-full.png"');
    expect(html).toContain("Create my password");
    expect(html).toContain('href="tel:+250792881863"');
    expect(html).toContain('href="mailto:help@example.test"');
    expect(html).toContain("https://wa.me/250792881863");
    expect(html).toContain("max-width");
  });
  it("plain-text contacts list every channel", () => {
    expect(supportLines(contacts).join("\n")).toMatch(/\+250 792 881 863[\s\S]*help@example\.test[\s\S]*250792881863/);
  });
});

describe("staff invitation status", () => {
  const now = new Date("2026-12-03T10:00:00Z");
  const t = (o = {}) => ({ createdAt: new Date("2026-12-02T10:00:00Z"), expiresAt: new Date("2026-12-05T10:00:00Z"), usedAt: null, supersededAt: null, emailStatus: "SENT", emailError: null, emailedAt: new Date("2026-12-02T10:00:00Z"), ...o });
  it("covers every state", () => {
    expect(staffInviteStatus(new Date(), true, t(), now)).toBe("ACTIVE");
    expect(staffInviteStatus(null, false, null, now)).toBe("ACTIVE");
    expect(staffInviteStatus(null, true, null, now)).toBe("LEGACY");
    expect(staffInviteStatus(null, true, t({ emailStatus: null }), now)).toBe("PENDING");
    expect(staffInviteStatus(null, true, t({ emailStatus: "FAILED" }), now)).toBe("FAILED");
    expect(staffInviteStatus(null, true, t({ emailStatus: "SKIPPED" }), now)).toBe("NOT_SENT");
    expect(staffInviteStatus(null, true, t({ expiresAt: new Date("2026-12-03T09:00:00Z") }), now)).toBe("EXPIRED");
    expect(staffInviteStatus(null, true, t(), now)).toBe("SENT");
  });
});

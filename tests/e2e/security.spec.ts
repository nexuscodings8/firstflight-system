import { expect, test, type Page } from "@playwright/test";
import { sql } from "./db";

// Security behaviour: browser protections, script injection, redirects, password guessing, and access to other
// people's records. (Uploads with fake file types are covered in phase4.spec.)
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const evil = { name: `<img src=x onerror="window.__pwned=1">Mallory ${stamp}`, email: `mallory-${stamp}@example.test`, phone: `+25072${String(stamp).slice(-7)}`, password: "Mallory-Test-2026" };

async function signIn(page: Page, email: string, password: string, path = "/login") {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe.serial("security", () => {
  test("every page carries a strict content security policy with a fresh nonce", async ({ request }) => {
    const a = await request.get("/login"), b = await request.get("/login");
    const csp = a.headers()["content-security-policy"];
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]{20,}' 'strict-dynamic'/);
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toMatch(/'unsafe-eval'/);
    for (const d of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'", "connect-src 'self'"]) expect(csp).toContain(d);
    expect(csp.match(/nonce-([^']+)/)![1]).not.toBe(b.headers()["content-security-policy"].match(/nonce-([^']+)/)![1]);
    const h = a.headers();
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    expect(h["strict-transport-security"]).toMatch(/max-age=\d{7,}/);
    expect(h["x-powered-by"]).toBeUndefined();
  });

  test("text that looks like code is shown as text, never run", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Full name").fill(evil.name);
    await page.getByLabel("Email").fill(evil.email);
    await page.getByLabel("Phone").fill(evil.phone);
    await page.getByLabel("Create Password").fill(evil.password);
    await page.getByLabel("Confirm Password").fill(evil.password);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/portal/);
    await page.goto("/portal/profile");
    await expect(page.locator("body")).toContainText("onerror=");
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    // Injected HTML with an inline event handler (the usual attack) is refused by the browser's policy.
    const ran = await page.evaluate(() => new Promise<boolean>((done) => {
      document.body.insertAdjacentHTML("beforeend", '<img src="data:," onload="window.__inline = 1" onerror="window.__inline = 1">');
      setTimeout(() => done((window as unknown as { __inline?: number }).__inline === 1), 300);
    }));
    expect(ran).toBe(false);
  });

  test("after sign-in, 'next' can't send people to another site", async ({ page }) => {
    for (const next of ["//evil.example/x", "/\t/evil.example", "/\\evil.example", "https://evil.example"]) {
      await page.goto("about:blank"); // leave the portal page (its own idle check would redirect it)
      await page.context().clearCookies();
      await signIn(page, evil.email, evil.password, `/login?next=${encodeURIComponent(next)}`);
      await page.waitForURL((u) => !/\/login$/.test(u.pathname));
      expect(new URL(page.url()).hostname).toMatch(/^(localhost|127\.0\.0\.1)$/); // still on this site
      expect(new URL(page.url()).pathname).toBe("/portal"); // the unsafe "next" was ignored
    }
  });

  test("password guessing is paused per account, whichever address the guesses come from", async ({ page }) => {
    await page.goto("about:blank"); // leave the portal page (its own idle check would redirect it)
    await page.context().clearCookies();
    for (let i = 0; i < 20; i++) {
      // Each attempt claims a different visitor address; the per-account limit still counts them all.
      await page.setExtraHTTPHeaders({ "x-forwarded-for": `203.0.113.${i + 1}` });
      await signIn(page, evil.email, `wrong-${i}-password`);
      await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
    }
    await page.setExtraHTTPHeaders({ "x-forwarded-for": "198.51.100.77" });
    await signIn(page, evil.email, evil.password); // even the right password waits
    await expect(page.getByText(/Too many wrong attempts/)).toBeVisible();
    const [log] = await sql<{ summary: string }>("select summary from activities where action = 'security.login_throttled' and entity_id = (select id from users where email = $1)", [evil.email]);
    expect(log.summary).toContain("paused for 15 minutes after 20 wrong passwords");
    await page.setExtraHTTPHeaders({});
  });

  test("a client can't open another client's application, documents, invoices or receipts", async ({ page }) => {
    await page.goto("about:blank"); // leave the portal page (its own idle check would redirect it)
    await page.context().clearCookies();
    await signIn(page, "client@firstflight.test", PW);
    await page.waitForURL(/\/portal/);
    const [other] = await sql<{ id: string }>("select a.id from applications a join users u on u.id = a.client_id where u.email <> 'client@firstflight.test' limit 1");
    const res = await page.goto(`/portal/applications/${other.id}`);
    expect(res!.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
    const [inv] = await sql<{ id: string }>("select i.id from invoices i join applications a on a.id = i.application_id join users u on u.id = a.client_id where u.email <> 'client@firstflight.test' limit 1");
    if (inv) expect((await page.request.get(`/billing/invoices/${inv.id}/pdf`)).status()).toBe(404);
    const [pay] = await sql<{ id: string }>("select p.id from payments p join invoices i on i.id = p.invoice_id join applications a on a.id = i.application_id join users u on u.id = a.client_id where u.email <> 'client@firstflight.test' limit 1");
    if (pay) expect((await page.request.get(`/billing/receipts/${pay.id}/pdf`)).status()).toBe(404);
    const [doc] = await sql<{ id: string }>("select d.id from documents d join applications a on a.id = d.application_id join users u on u.id = a.client_id where u.email <> 'client@firstflight.test' limit 1");
    if (doc) expect((await page.request.get(`/api/documents/${doc.id}`)).status()).toBe(404);
    // Staff exports are not for clients.
    for (const p of ["/staff/accounting/export?type=trial", "/staff/commissions/report/csv?from=2026-01-01&to=2026-12-31"]) expect((await page.request.get(p)).status()).toBe(404);
    expect((await page.request.get("/staff/finance/report/csv?month=2026-01")).status()).toBe(403);
  });

  test("signed-out visitors get nothing private", async ({ request }) => {
    const [doc] = await sql<{ id: string }>("select id from documents limit 1");
    if (doc) expect((await request.get(`/api/documents/${doc.id}`)).status()).toBe(401);
    const [inv] = await sql<{ id: string }>("select id from invoices limit 1");
    if (inv) expect((await request.get(`/billing/invoices/${inv.id}/pdf`)).status()).toBe(401);
    const r = await request.get("/staff/finance", { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(r.status());
  });

  test("a new password must meet the same rules when changing it", async ({ page }) => {
    await page.goto("about:blank"); // leave the portal page (its own idle check would redirect it)
    await page.context().clearCookies();
    const pw = "Changer-Test-2026";
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Password Changer");
    await page.getByLabel("Email").fill(`changer-${stamp}@example.test`);
    await page.getByLabel("Phone").fill(`+25071${String(stamp).slice(-7)}`);
    await page.getByLabel("Create Password").fill(pw);
    await page.getByLabel("Confirm Password").fill(pw);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/portal/);
    await page.goto("/account/password");
    await page.getByLabel("Current password").fill(pw);
    await page.getByLabel("New password", { exact: true }).fill("abcdefghijkl");
    await page.getByLabel("Repeat new password").fill("abcdefghijkl");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "letters and numbers" })).toBeVisible();
  });
});

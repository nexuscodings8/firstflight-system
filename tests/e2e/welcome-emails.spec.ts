import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";
import { sql } from "./db";

// Account-creation emails and client support contacts: staff get a single-use invitation (no password anywhere),
// administrators follow and resend it, clients get a welcome email in the background and keep going, and the
// portal shows the official contacts that administrators manage in Settings.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const staff = { name: "Invited Officer", email: `invited.officer.${stamp}@example.test`, password: "Officer-Own-2026" };
const client = { name: "Welcome Tester", email: `welcome-${stamp}@example.test`, phone: `+25078${String(stamp).slice(-7)}`, password: "Welcome-Path-2026" };

async function as(browser: Browser, email: string, password = PW, path = loginPath(email)) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(notLogin);
  return { page, close: () => ctx.close() };
}
const pathOf = (link: string) => { const u = new URL(link); return u.pathname + u.search; };
const lastMail = async (to: string) => (await sql<{ subject: string; body: string; status: string }>("select subject, body, status from email_log where to_email = $1 order by created_at desc limit 1", [to]))[0];
const row = (p: Page) => p.locator("li", { hasText: staff.email });

test.describe.serial("account creation emails and support contacts", () => {
  test.describe.configure({ timeout: 150_000 });
  let firstLink = "", link = "";

  test("an administrator sets the invitation validity; a new staff member gets an invitation, never a password", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/settings?tab=email");
    await a.page.getByLabel("Staff invitation link valid for (days)").evaluate((el) => el.removeAttribute("max")); // the server checks too
    await a.page.getByLabel("Staff invitation link valid for (days)").fill("31");
    await a.page.getByRole("button", { name: "Save email settings" }).click();
    await expect(a.page.getByRole("alert").filter({ hasText: "1 to 30 days" })).toBeVisible();
    await a.page.getByLabel("Staff invitation link valid for (days)").fill("5");
    await a.page.getByRole("button", { name: "Save email settings" }).click();
    await expect(a.page.getByRole("status").filter({ hasText: "Email settings saved" })).toBeVisible();

    await a.page.goto("/staff/users");
    await a.page.getByLabel("Full name").fill(staff.name);
    await a.page.getByLabel("Email").fill(staff.email);
    await a.page.getByLabel("Role").first().selectOption("CONSULTANT");
    await a.page.getByRole("button", { name: "Create account" }).click();
    const status = a.page.getByRole("status").filter({ hasText: "Employee number" }).first();
    await expect(status).toContainText(/Account created for Invited Officer\. Employee number: FF-EMP-\d{4,}/);
    const emp = (await status.textContent())!.match(/FF-EMP-\d{4,}/)![0];
    firstLink = (await a.page.getByTestId("invite-link").textContent())!.trim(); // shown because the test server sends no email
    expect(firstLink).toMatch(/\/activate\?token=[A-Za-z0-9_-]{20,}$/);

    const mail = await lastMail(staff.email);
    expect(mail.subject).toContain("FIRST FLIGHT");
    for (const s of ["Invited Officer", emp, "Consultant", "/activate?token=[removed]", "/staff/login", "5 days"]) expect(mail.body).toContain(s);
    expect(mail.body).not.toContain(new URL(firstLink).searchParams.get("token")!);
    expect(mail.body).not.toMatch(/(temporary|your) password(?: is)?:\s*(?!http)\S+/i); // no credential in the email
    const [t] = await sql<{ email_status: string; days: number }>("select email_status, cast(round(timestampdiff(second, created_at, expires_at) / 86400) as signed) days from account_tokens where user_id = (select id from users where email = $1) order by created_at desc limit 1", [staff.email]);
    expect(Number(t.days)).toBe(5);
    // The temporary credential is never stored readably, logged or shown on the dashboard.
    const acts = await sql<{ summary: string; changes: string | null }>("select summary, cast(changes as char) changes from activities where entity_id = (select id from users where email = $1)", [staff.email]);
    for (const x of acts) expect(`${x.summary} ${x.changes ?? ""}`).not.toContain(new URL(firstLink).searchParams.get("token")!);

    await a.page.reload();
    await expect(row(a.page).getByTestId("invite-status")).toHaveText(/Invitation (not emailed|sent|email failed)/);
    await expect(row(a.page)).not.toContainText(/Temporary password/);
    await a.close();
  });

  test("the staff member can't sign in before creating a password; resending invalidates the old link", async ({ browser }) => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto("/staff/login");
    await p.getByLabel("Email").fill(staff.email);
    await p.getByLabel("Password", { exact: true }).fill("anything-at-all-1");
    await p.getByRole("button", { name: "Sign in" }).click();
    await expect(p.getByRole("alert")).toBeVisible();

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(`/staff/users?q=${encodeURIComponent(staff.email)}`);
    await row(a.page).getByRole("button", { name: "Resend invitation" }).click();
    link = (await row(a.page).getByTestId("invite-link").textContent())!.trim();
    expect(link).not.toBe(firstLink);
    expect(Number((await sql<{ n: number }>("select count(*) n from users where email = $1", [staff.email]))[0].n)).toBe(1); // no second account
    await a.close();

    await p.goto(pathOf(firstLink));
    await expect(p.getByTestId("link-invalid")).toBeVisible();
    await ctx.close();
  });

  test("the staff member creates their password and lands in the Staff portal; the link can't be reused", async ({ browser }) => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(pathOf(link));
    await expect(p.getByText("Welcome to the FIRST FLIGHT team")).toBeVisible();
    await p.getByLabel("Create Password", { exact: true }).fill(staff.password);
    await p.getByLabel("Confirm Password", { exact: true }).fill(staff.password);
    await p.getByRole("button", { name: "Activate and sign in" }).click();
    await p.waitForURL(/\/staff(\/|$|\?)/);
    await expect(p.getByRole("heading", { name: /Welcome, Invited/ })).toBeVisible();
    await p.goto(pathOf(link));
    await expect(p.getByTestId("link-invalid")).toBeVisible();
    await ctx.close();

    const o = await as(browser, staff.email, staff.password, "/staff/login");
    await expect(o.page).toHaveURL(/\/staff/);
    await o.close();
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(`/staff/users?q=${encodeURIComponent(staff.email)}`);
    await expect(row(a.page).getByTestId("invite-status")).toHaveCount(0); // password created: nothing pending
    await expect(row(a.page).getByRole("button", { name: /invitation/i })).toHaveCount(0);
    await a.close();
  });

  test("a client who registers continues straight away; the welcome email goes in the background", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/register?next=/portal/new");
    await page.getByLabel("Full name").fill(client.name);
    await page.getByLabel("Email").fill(client.email);
    await page.getByLabel("Phone").fill(client.phone);
    await page.getByLabel("Create Password").fill(client.password);
    await page.getByLabel("Confirm Password").fill(client.password);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/portal\/new/); // no "check your email" step
    await expect.poll(async () => (await lastMail(client.email))?.subject, { timeout: 15_000 }).toBe("Welcome to FIRST FLIGHT LTD – Continue Your Application");
    const mail = await lastMail(client.email);
    for (const s of ["Welcome Tester", "/portal/new", "/login", "automatic"]) expect(mail.body).toContain(s);
    expect(mail.body).not.toContain(client.password);
    await ctx.close();
  });

  test("administrators manage the support contacts; the client portal shows them as working links", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/settings?tab=email");
    const before = { email: await a.page.getByLabel("Support email").inputValue(), phone: await a.page.getByLabel("Support phone").inputValue(), wa: await a.page.getByLabel(/WhatsApp number/).inputValue(), hours: await a.page.getByLabel("Support hours").inputValue() };
    await a.page.getByLabel("Support phone").fill("+250 700 000 111");
    await a.page.getByLabel(/WhatsApp number/).fill("250 700-000-222");
    await a.page.getByLabel("Support hours").fill("Mon–Sat 8:00–18:00");
    await a.page.getByRole("button", { name: "Save support contacts" }).click();
    await expect(a.page.getByRole("status").filter({ hasText: "Support contacts saved" })).toBeVisible();

    const c = await as(browser, client.email, client.password);
    await c.page.goto("/portal");
    await c.page.getByRole("link", { name: "Contact support" }).first().click();
    await expect(c.page).toHaveURL(/\/portal\/support/);
    const box = c.page.getByTestId("support-contacts").first();
    await expect(box).toContainText("Need assistance with your application? Our support team is ready to help.");
    await expect(box).toContainText("automated emails are generated by our system");
    await expect(box.getByTestId("support-phone").filter({ hasText: "+250 700 000 111" })).toHaveAttribute("href", "tel:+250700000111");
    await expect(box.locator('[data-testid="support-whatsapp"][href="https://wa.me/250700000222"]')).toHaveCount(1);
    await expect(box.getByTestId("support-email")).toHaveAttribute("href", `mailto:${before.email}`);
    await expect(box.getByTestId("support-hours")).toContainText("Mon–Sat 8:00–18:00");
    await c.close();

    await a.page.getByLabel("Support phone").fill(before.phone);
    await a.page.getByLabel(/WhatsApp number/).fill(before.wa);
    await a.page.getByLabel("Support hours").fill(before.hours);
    await a.page.getByRole("button", { name: "Save support contacts" }).click();
    await expect(a.page.getByRole("status").filter({ hasText: "Support contacts saved" })).toBeVisible();
    await a.page.getByLabel("Staff invitation link valid for (days)").fill("3");
    await a.page.getByRole("button", { name: "Save email settings" }).click();
    await expect(a.page.getByRole("status").filter({ hasText: "Email settings saved" })).toBeVisible();
    await a.close();
  });

  test("only administrators reach the email settings", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/settings?tab=email");
    await expect(f.page.getByLabel("Support email")).toHaveCount(0);
    await f.close();
  });
});

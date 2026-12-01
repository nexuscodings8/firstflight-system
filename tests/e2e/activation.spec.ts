import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { expect, test, type Browser } from "@playwright/test";
import { loginPath, notLogin } from "./portal";

// Existing clients registered by staff: welcome email with a secure single-use activation link, statuses staff can
// follow (and resend), password creation, and the client seeing what was already registered, with no duplicates.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const who = { name: "Claudine Uwase", email: `claudine-${stamp}@example.test`, phone: `+25073${String(stamp).slice(-7)}`, password: "Claudine-Pass-2026" };

function dbUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const line = fs.readFileSync(path.join(__dirname, "../../.env"), "utf8").split("\n").find((l) => l.startsWith("DATABASE_URL="));
  return line!.slice("DATABASE_URL=".length).replace(/^"|"$/g, "");
}
async function sql<T = Record<string, unknown>>(q: string, params: unknown[] = []) {
  const c = new pg.Client({ connectionString: dbUrl() });
  await c.connect();
  try { return (await c.query(q, params)).rows as T[]; } finally { await c.end(); }
}
async function as(browser: Browser, email: string, password = PW) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(loginPath(email));
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(notLogin);
  return { page, close: () => ctx.close() };
}
const rowOf = (p: import("@playwright/test").Page) => p.locator(`[data-testid="client-access"][data-email="${who.email}"]`);
const pathOf = (link: string) => { const u = new URL(link); return u.pathname + u.search; };

test.describe.serial("existing client registration and portal activation", () => {
  test.describe.configure({ timeout: 150_000 });
  let firstLink = "", link = "", appRef = "";

  test("staff register an existing client: the welcome email names the application and carries a secure link", async ({ browser }) => {
    const k = await as(browser, "consultant2@firstflight.test");
    await k.page.goto("/staff/clients/new?existing=1");
    await k.page.getByLabel("Full name").fill(who.name);
    await k.page.getByLabel("Email", { exact: true }).fill(who.email);
    await k.page.getByLabel("Phone (with country code)").fill(who.phone);
    await k.page.getByLabel("Service being received").selectOption({ label: "MSc Data Science, University of Manitoba" });
    const served = k.page.getByLabel("Consultant Who Served This Client");
    await served.selectOption((await served.locator("option", { hasText: "(you)" }).getAttribute("value"))!);
    await k.page.getByLabel("Actual current stage").selectOption("ELIGIBILITY_REVIEW");
    await k.page.getByRole("button", { name: "Register existing client" }).click();
    await expect(k.page.getByRole("status").filter({ hasText: /open at Eligibility review/ }).first()).toBeVisible();
    firstLink = (await k.page.getByTestId("activation-link").textContent())!.trim();
    const [app] = await sql<{ reference: string }>("select a.reference from applications a join users u on u.id = a.client_id where u.email = $1", [who.email]);
    appRef = app.reference;
    const [mail] = await sql<{ subject: string; body: string; status: string }>("select subject, body, status from email_log where to_email = $1 order by created_at desc limit 1", [who.email]);
    expect(mail.subject).toBe("Welcome to FIRST FLIGHT: activate your client portal");
    expect(mail.body).toContain(appRef);
    expect(mail.body).toContain("MSc Data Science");
    expect(mail.body).toContain("Current stage: Eligibility review");
    expect(mail.body).toContain("Your consultant: Yves Ndayisaba");
    expect(mail.body).toContain("/activate?token=[removed]"); // the stored copy never holds a usable link
    expect(mail.body).not.toContain(new URL(firstLink).searchParams.get("token")!);
    expect(mail.body).not.toMatch(/password: \S+/i); // no password in the email
    const [t] = await sql<{ email_status: string; email_to: string; days: number }>("select email_status, email_to, round(extract(epoch from (expires_at - created_at)) / 86400)::int days from account_tokens where user_id = (select id from users where email = $1) order by created_at desc limit 1", [who.email]);
    expect([t.email_to, t.days]).toEqual([who.email, 7]);
    expect(["SENT", "SKIPPED", "FAILED"]).toContain(t.email_status);
    await k.close();
  });

  test("staff follow the activation status and resend: a failed or expired email gets a new link, the old one stops working", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await sql("update account_tokens set email_status = 'FAILED', email_error = 'Mailbox unavailable' where user_id = (select id from users where email = $1)", [who.email]);
    await a.page.goto(`/staff/clients?q=${encodeURIComponent(who.email)}`);
    await expect(rowOf(a.page)).toContainText("Activation email failed");
    await expect(rowOf(a.page)).toContainText("Mailbox unavailable");
    await rowOf(a.page).getByRole("button", { name: "Resend activation email" }).click();
    const msg = a.page.getByRole("alert").or(a.page.getByRole("status")).filter({ hasText: /activate\?token=|new activation email was sent/ }).first();
    await expect(msg).toBeVisible();
    // Without email delivery here, the new link is shown to staff to hand over; with it, the email goes out.
    const m = (await msg.textContent())!.match(/https?:\/\/\S+\/activate\?token=[A-Za-z0-9_-]+/);
    expect(m).not.toBeNull();
    link = m![0];
    // Simulate delivery, then expiry, of the new link.
    await sql("update account_tokens set email_status = 'SENT', email_error = null where user_id = (select id from users where email = $1) and used_at is null", [who.email]);
    await a.page.reload();
    await expect(rowOf(a.page)).toContainText("Activation email sent · awaiting password creation");
    await a.page.goto(pathOf(firstLink));
    await expect(a.page.getByTestId("link-invalid")).toBeVisible(); // replaced by the resend
    await a.close();
  });

  test("expired links can't activate; the client asks for a new one", async ({ browser }) => {
    await sql("update account_tokens set expires_at = now() - interval '1 minute' where user_id = (select id from users where email = $1) and used_at is null", [who.email]);
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(pathOf(link));
    await expect(p.getByTestId("link-invalid")).toBeVisible();
    const before = (await sql<{ n: number }>("select count(*)::int n from account_tokens where user_id = (select id from users where email = $1)", [who.email]))[0].n;
    await p.getByLabel("Your email address").fill(who.email);
    await p.getByRole("button", { name: "Email me a new activation link" }).click();
    await expect(p.getByRole("status")).toContainText("a new activation link is on its way");
    expect((await sql<{ n: number }>("select count(*)::int n from account_tokens where user_id = (select id from users where email = $1)", [who.email]))[0].n).toBe(before + 1);
    // An unknown email gets the same answer, and nothing is created.
    await p.reload();
    await p.getByLabel("Your email address").fill(`nobody-${stamp}@example.test`);
    await p.getByRole("button", { name: "Email me a new activation link" }).click();
    await expect(p.getByRole("status")).toContainText("a new activation link is on its way");
    await ctx.close();
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(`/staff/clients?q=${encodeURIComponent(who.email)}`);
    await rowOf(a.page).getByRole("button", { name: "Resend activation email" }).click();
    const msg = a.page.getByRole("alert").or(a.page.getByRole("status")).filter({ hasText: /activate\?token=/ }).first();
    link = (await msg.textContent())!.match(/https?:\/\/\S+\/activate\?token=[A-Za-z0-9_-]+/)![0];
    await a.close();
  });

  test("the client creates and confirms a password, sees their registered application, and the link can't be reused", async ({ browser }) => {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(pathOf(link));
    await expect(p.getByLabel("Email")).toHaveValue(who.email);
    await p.getByLabel("Create Password", { exact: true }).fill(who.password);
    await p.getByLabel("Confirm Password", { exact: true }).fill("Something-Else-2026");
    await p.getByRole("button", { name: "Activate and sign in" }).click();
    await expect(p.getByRole("alert").filter({ hasText: /match/i })).toBeVisible();
    await p.getByLabel("Confirm Password", { exact: true }).fill(who.password);
    await p.getByRole("button", { name: "Activate and sign in" }).click();
    await expect(p.getByTestId("activated-welcome")).toBeVisible();
    await expect(p.getByText(appRef).first()).toBeVisible();
    await p.goto("/portal/applications");
    await expect(p.getByText(appRef).first()).toBeVisible();
    await ctx.close();
    // Single use.
    const ctx2 = await browser.newContext();
    const p2 = await ctx2.newPage();
    await p2.goto(pathOf(link));
    await expect(p2.getByTestId("link-invalid")).toBeVisible();
    await ctx2.close();
    // No duplicates: one account, one application.
    expect((await sql<{ n: number }>("select count(*)::int n from users where email = $1", [who.email]))[0].n).toBe(1);
    expect((await sql<{ n: number }>("select count(*)::int n from applications a join users u on u.id = a.client_id where u.email = $1", [who.email]))[0].n).toBe(1);
    // Normal sign-in from now on.
    const c = await as(browser, who.email, who.password);
    await c.page.goto("/portal/applications");
    await expect(c.page.getByText(appRef).first()).toBeVisible();
    await c.close();
  });

  test("an active account is never sent another activation: a new application only triggers a notification", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(`/staff/clients?q=${encodeURIComponent(who.email)}`);
    await expect(rowOf(a.page)).toContainText("Account activated");
    await expect(rowOf(a.page).getByRole("button", { name: /activation email/ })).toHaveCount(0);
    const tokens = (await sql<{ n: number }>("select count(*)::int n from account_tokens where user_id = (select id from users where email = $1)", [who.email]))[0].n;
    await sql("update applications set status = 'WITHDRAWN' where client_id = (select id from users where email = $1)", [who.email]);
    await a.page.goto("/staff/clients/new");
    await a.page.getByLabel("Full name").fill(who.name);
    await a.page.getByLabel("Email", { exact: true }).fill(who.email);
    await a.page.getByLabel("Phone (with country code)").fill(who.phone);
    await a.page.getByLabel("Open an application for (optional)").selectOption({ label: "MSc Data Science, University of Manitoba" });
    await a.page.getByLabel(/If this email already has a client account/).check();
    await a.page.getByRole("button", { name: "Create client account" }).click();
    await expect(a.page.getByRole("status").filter({ hasText: /already has an active portal account/ }).first()).toBeVisible();
    expect((await sql<{ n: number }>("select count(*)::int n from account_tokens where user_id = (select id from users where email = $1)", [who.email]))[0].n).toBe(tokens);
    expect((await sql<{ n: number }>("select count(*)::int n from users where email = $1", [who.email]))[0].n).toBe(1);
    const [mail] = await sql<{ subject: string }>("select subject from email_log where to_email = $1 order by created_at desc limit 1", [who.email]);
    expect(mail.subject).toBe("A new application was registered for you at FIRST FLIGHT");
    expect((await sql<{ n: number }>("select count(*)::int n from activities where entity_id = (select id from users where email = $1) and action in ('client.activation_sent', 'client.activation_email_failed', 'client.activated')", [who.email]))[0].n).toBeGreaterThanOrEqual(4);
    await a.close();
  });
});

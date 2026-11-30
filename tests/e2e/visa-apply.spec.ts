import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { expect, test, type Browser } from "@playwright/test";
import { loginPath, notLogin } from "./portal";

// Visa services start a real visa application, the same way as Work Abroad and Study Abroad: requirements are
// open to everyone; "Apply for This Visa" → register or sign in → the visa application is created and opened.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();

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
const appsOf = (email: string) => sql<{ id: string; reference: string; service: string; visa_stage: string; title: string }>("select a.id, a.reference, a.service, a.visa_stage, a.selection->>'title' title from applications a join users u on u.id = a.client_id where u.email = $1", [email]);

test.describe.serial("visa services: from the requirements to a real visa application", () => {
  test.describe.configure({ timeout: 120_000 });
  const visitor = { name: "Aline Ingabire", email: `aline-${stamp}@example.test`, phone: `+25078${String(stamp).slice(-7)}`, password: "Aline-Pass-2026" };

  test("a visitor checks the requirements without an account, applies, registers, and the visa application is created", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/visa");
    await expect(page.getByTestId("visa-service").filter({ hasText: "Tourist" })).toBeVisible(); // all visa services listed
    await page.getByRole("radiogroup").getByText("Tourist", { exact: true }).click();
    await page.getByLabel("2. Destination country").selectOption("GB");
    await page.getByRole("button", { name: "Show the requirements" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("UK Standard Visitor visa (tourism)");
    await expect(page.getByText("Bank statements for the last 6 months")).toBeVisible();
    await page.getByRole("link", { name: "Apply for This Visa" }).click();
    // Not signed in → registration, with the choice kept.
    await page.waitForURL(/\/register\?next=/);
    await expect(page.getByTestId("apply-continue")).toBeVisible();
    await page.getByLabel("Full name").fill(visitor.name);
    await page.getByLabel("Email").fill(visitor.email);
    await page.getByLabel("Phone").fill(visitor.phone);
    await page.getByLabel("Create Password").fill(visitor.password);
    await page.getByLabel("Confirm Password").fill(visitor.password);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Application FF-VP-\d{4}-\d{4} submitted/ })).toBeVisible({ timeout: 20_000 });
    const [app] = await appsOf(visitor.email);
    expect([app.service, app.visa_stage, app.title]).toEqual(["VISA", "REQUEST", "UK Standard Visitor visa (tourism)"]);
    const [vc] = await sql<{ category_name: string; destination_iso: string }>("select category_name, destination_iso from visa_cases where application_id = $1", [app.id]);
    expect([vc.category_name, vc.destination_iso]).toEqual(["Tourist", "GB"]);
    expect((await sql<{ n: number }>("select count(*)::int n from checklist_items where application_id = $1 and mandatory", [app.id]))[0].n).toBe(6);
    expect((await sql<{ n: number }>("select count(*)::int n from enquiries e join users u on u.email = $1 where e.email = u.email", [visitor.email]))[0].n).toBe(0); // no enquiry
    // The portal shows it: reference, visa type, destination, the six stages and the documents to upload.
    await expect(page.getByText(app.reference).first()).toBeVisible();
    await expect(page.getByTestId("visa-flow")).toContainText("Tourist · United Kingdom");
    await expect(page.getByTestId("visa-tracker").locator('[data-stage="REQUEST"]')).toHaveAttribute("data-state", "In progress");
    await expect(page.getByLabel("Choose a file for Valid passport", { exact: true })).toBeVisible();
    await page.goto("/portal/applications");
    await expect(page.getByText(app.reference).first()).toBeVisible();
    // The redirect is relative, so behind a proxy the browser stays on the public site address.
    const head = await page.request.get("/apply/start?visa=none&dest=GB&purpose=tourist", { maxRedirects: 0 });
    expect(head.status()).toBe(303);
    expect(head.headers()["location"]).toMatch(/^\/portal\/applications\//);
    // Repeating the continuation or refreshing never creates a second application.
    await page.goto("/apply/start?visa=none&dest=GB&purpose=tourist");
    await expect(page.getByText("You already have an application in progress, so we opened it for you.")).toBeVisible();
    expect(await appsOf(visitor.email)).toHaveLength(1);
    await ctx.close();
  });

  test("the visa application reaches the staff portals; the consultant takes it and starts the document check", async ({ browser }) => {
    const [app] = await appsOf(visitor.email);
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/visa-services");
    await expect(a.page.getByTestId("visa-app-row").filter({ hasText: app.reference })).toContainText("Not assigned");
    await a.page.goto("/staff/applications");
    await expect(a.page.locator("tr", { hasText: app.reference })).toContainText("Visa: Service request");
    await a.close();
    const k = await as(browser, "consultant2@firstflight.test");
    await k.page.goto("/staff/available");
    const card = k.page.getByTestId("available-client").filter({ hasText: visitor.name });
    await expect(card).toContainText(app.reference);
    await card.getByRole("button", { name: "Assign to myself" }).click();
    await expect(k.page.getByRole("status").filter({ hasText: /is now assigned to you/ }).first()).toBeVisible();
    expect((await appsOf(visitor.email))[0].visa_stage).toBe("DOCUMENTS");
    await k.page.goto(`/staff/applications/${app.id}`);
    await expect(k.page.getByTestId("visa-step-2")).toContainText("Mark each document valid or invalid");
    await k.close();
    const c = await as(browser, visitor.email, visitor.password);
    await c.page.goto(`/portal/applications/${app.id}`);
    const f = c.page.locator("form", { has: c.page.getByLabel("Choose a file for Valid passport", { exact: true }) });
    await f.getByLabel("Choose a file for Valid passport", { exact: true }).setInputFiles(path.join(__dirname, "sample.pdf"));
    await f.getByRole("button", { name: "Upload" }).click();
    await expect(f.getByRole("status")).toBeVisible();
    await c.close();
    const k2 = await as(browser, "consultant2@firstflight.test");
    await k2.page.goto(`/staff/applications/${app.id}`);
    await k2.page.getByRole("button", { name: "Verify Valid passport", exact: true }).click();
    await expect(k2.page.getByRole("status").filter({ hasText: "Valid passport verified" }).first()).toBeVisible();
    await k2.close();
  });

  test("an existing client signs in from Apply for This Visa; a visa with no published requirements still opens a real application", async ({ browser }) => {
    const existing = { name: "Patrick Nshuti", email: `patrick-${stamp}@example.test`, phone: `+25079${String(stamp + 3).slice(-7)}`, password: "Patrick-Pass-2026" };
    // An account made earlier.
    const ctx0 = await browser.newContext();
    const p0 = await ctx0.newPage();
    await p0.goto("/register");
    await p0.getByLabel("Full name").fill(existing.name);
    await p0.getByLabel("Email").fill(existing.email);
    await p0.getByLabel("Phone").fill(existing.phone);
    await p0.getByLabel("Create Password").fill(existing.password);
    await p0.getByLabel("Confirm Password").fill(existing.password);
    await p0.getByRole("button", { name: "Create account" }).click();
    await p0.waitForURL(/\/portal/);
    await ctx0.close();
    // Later, signed out: Japan business visa (no published requirements).
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto("/visa/result?dest=JP&purpose=business");
    await expect(page.getByTestId("requirements-to-confirm")).toBeVisible();
    await page.getByRole("link", { name: "Apply for This Visa" }).click();
    await page.waitForURL(/\/register\?next=/);
    await page.getByRole("main").getByRole("link", { name: "Sign in", exact: true }).click();
    await page.waitForURL(/\/login\?next=/);
    await expect(page.getByRole("heading", { name: "Client sign in" })).toBeVisible();
    await page.getByLabel("Email").fill(existing.email);
    await expect(page.getByLabel("Email")).toHaveValue(existing.email);
    await page.getByLabel("Password", { exact: true }).fill(existing.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("status").filter({ hasText: /Application FF-VP-\d{4}-\d{4} submitted/ })).toBeVisible({ timeout: 20_000 });
    const [app] = await appsOf(existing.email);
    expect([app.service, app.visa_stage, app.title]).toEqual(["VISA", "REQUEST", "Business visa: Japan"]);
    const [vc] = await sql<{ category_name: string; destination_iso: string }>("select category_name, destination_iso from visa_cases where application_id = $1", [app.id]);
    expect([vc.category_name, vc.destination_iso]).toEqual(["Business", "JP"]);
    await expect(page.getByTestId("visa-flow")).toContainText("Business · Japan");
    await ctx.close();
  });
});

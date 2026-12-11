import { expect, test, type Browser, type Page } from "@playwright/test";
import { claimFromAvailable } from "./claim";
import { loginPath, notLogin } from "./portal";
import { sql } from "./db";

// Staff always register a client for a service, so the application opens with the account and the client shows up
// in the lists straight away. When there is nothing to choose, the form says why instead of an empty list.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const PROGRAM = "MSc Data Science, University of Manitoba";

async function as(browser: Browser, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(loginPath(email));
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(notLogin);
  return { page, close: () => ctx.close() };
}
async function register(p: Page, name: string, email: string, phone: string) {
  await p.goto("/staff/clients/new");
  await p.getByLabel("Full name").fill(name);
  await p.getByLabel("Email", { exact: true }).fill(email);
  await p.getByLabel("Phone (with country code)").fill(phone);
  await p.getByLabel("Service the client is applying for").selectOption({ label: PROGRAM });
  await p.getByRole("button", { name: "Create client account" }).click();
  await expect(p.getByRole("status").filter({ hasText: `Account created for ${name}` })).toBeVisible();
}
const refOf = async (email: string) => (await sql<{ reference: string }>("select a.reference from applications a join users u on u.id = a.client_id where u.email = $1", [email]))[0]?.reference;

test.describe.serial("registering a client from the staff portal", () => {
  test.beforeEach(async () => { await sql("delete from rate_limits"); });

  test("registered by an administrator: in Available clients, Applications and Clients straight away", async ({ browser }) => {
    const c = { name: `Office Walk-in ${stamp}`, email: `walkin-${stamp}@example.test` };
    const a = await as(browser, "admin@firstflight.test");
    await register(a.page, c.name, c.email, `+25078${String(stamp).slice(-7)}`);
    const ref = await refOf(c.email);
    expect(ref).toMatch(/^FF-SA-/);
    await a.page.goto("/staff/applications?unassigned=1");
    await expect(a.page.getByText(ref).first()).toBeVisible();
    await a.page.goto("/staff/assignments");
    await expect(a.page.getByText(ref).first()).toBeVisible();
    await a.page.goto(`/staff/clients?q=${encodeURIComponent(c.email)}`);
    await expect(a.page.getByRole("link", { name: ref })).toBeVisible();
    await a.close();
    // Consultants holding the service find the client in Available clients.
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto("/staff/available");
    await expect(k.page.getByText(c.name).first()).toBeVisible();
    await k.close();
  });

  test("registered by a consultant: in Available clients; once taken, in their Applications and Clients", async ({ browser }) => {
    const c = { name: `Consultant Client ${stamp}`, email: `kclient-${stamp}@example.test` };
    const k = await as(browser, "consultant@firstflight.test");
    await register(k.page, c.name, c.email, `+25072${String(stamp).slice(-7)}`);
    const ref = await refOf(c.email);
    await claimFromAvailable(k.page, c.email);
    await k.page.goto(`/staff/applications?q=${ref}`);
    await expect(k.page.getByText(ref).first()).toBeVisible();
    await k.page.goto(`/staff/clients?q=${encodeURIComponent(c.email)}`);
    await expect(k.page.getByRole("link", { name: ref })).toBeVisible();
    await k.close();
  });

  test("a consultant without any service sees why, and can't save an empty registration", async ({ browser }) => {
    const [k2] = await sql<{ id: string }>("select id from users where email = 'consultant2@firstflight.test'");
    const kept = await sql<{ service: string; granted_by_id: string | null }>("select service, granted_by_id from consultant_services where user_id = $1", [k2.id]);
    await sql("delete from consultant_services where user_id = $1", [k2.id]);
    try {
      const k = await as(browser, "consultant2@firstflight.test");
      await k.page.goto("/staff/clients/new");
      await expect(k.page.getByTestId("no-services")).toContainText("You haven't been given any service");
      await expect(k.page.getByRole("button", { name: "Create client account" })).toBeDisabled();
      await k.close();
    } finally {
      for (const r of kept) await sql("insert into consultant_services (user_id, service, granted_by_id) values ($1, $2, $3)", [k2.id, r.service, r.granted_by_id]);
    }
  });

  test("an account made earlier without an application gets one from the client list", async ({ browser }) => {
    const c = { name: `No Application ${stamp}`, email: `noapp-${stamp}@example.test`, phone: `+25073${String(stamp).slice(-7)}` };
    await sql("insert into users (id, name, email, phone, role, password_hash) values (uuid(), $1, $2, $3, 'CLIENT', 'x')", [c.name, c.email, c.phone]);
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(`/staff/clients?q=${encodeURIComponent(c.email)}`);
    await a.page.getByTestId("open-application").click();
    await expect(a.page.getByLabel("Email", { exact: true })).toHaveValue(c.email);
    await expect(a.page.getByLabel(/add the application to that account/)).toBeChecked();
    await a.page.getByLabel("Service the client is applying for").selectOption({ label: PROGRAM });
    await a.page.getByRole("button", { name: "Create client account" }).click();
    await expect(a.page.getByRole("status").filter({ hasText: `Application added to ${c.name}'s existing account` })).toBeVisible();
    expect(await refOf(c.email)).toMatch(/^FF-SA-/);
    await a.close();
  });

  test("existing client: the documents asked for follow the stage", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    const p = k.page;
    await p.goto("/staff/clients/new?existing=1");
    await p.getByLabel("Service being received").selectOption({ label: PROGRAM });
    const stage = p.getByLabel("Actual current stage");
    const shown = async () => ({
      contract: await p.getByLabel(/^Signed contract/).count(), offer: await p.getByLabel(/^Offer letter/).count(),
      visa: await p.getByLabel(/^Visa \(optional\)/).count(), payments: await p.getByTestId("previous-payment").count(),
    });
    await stage.selectOption("ELIGIBILITY_REVIEW");
    await expect(p.getByTestId("stage-needs")).toContainText("The client hasn't paid, signed or received any document yet");
    expect(await shown()).toEqual({ contract: 0, offer: 0, visa: 0, payments: 0 });
    await stage.selectOption("INITIAL_PAYMENT");
    expect(await shown()).toEqual({ contract: 0, offer: 0, visa: 0, payments: 1 });
    await expect(p.getByLabel("Amount")).not.toHaveAttribute("required", "");
    await stage.selectOption("DOCUMENT_SIGNING");
    await expect(p.getByTestId("stage-needs")).toContainText("At this stage you can add previous payments. Everything is optional");
    // Clients served before the platform: nothing is mandatory, even where the stage implies it exists.
    await expect(p.getByLabel("Amount")).not.toHaveAttribute("required", "");
    await stage.selectOption("PROCESSING");
    expect(await shown()).toEqual({ contract: 1, offer: 0, visa: 0, payments: 1 });
    await stage.selectOption("VISA_PROCESSING");
    expect(await shown()).toEqual({ contract: 1, offer: 1, visa: 0, payments: 1 });
    await stage.selectOption("FINAL_COLLECTION");
    await expect(p.getByTestId("stage-needs")).toContainText("At this stage you can add previous payments, the signed contract, the offer letter and the visa.");
    for (const f of [/^Signed contract/, /^Offer letter/, /^Visa \(optional\)/]) await expect(p.getByLabel(f)).not.toHaveAttribute("required", "");
    // Visa processing services have no offer letter.
    const visa = await p.locator("#c-listing option[value^='visa:']").first().getAttribute("value");
    await p.getByLabel("Service being received").selectOption(visa!);
    expect(await shown()).toEqual({ contract: 1, offer: 0, visa: 1, payments: 1 });

    // A client at Eligibility review is registered with no documents at all.
    const c = { name: `Early Client ${stamp}`, email: `early-${stamp}@example.test` };
    await p.goto("/staff/clients/new?existing=1");
    await p.getByLabel("Full name").fill(c.name);
    await p.getByLabel("Email", { exact: true }).fill(c.email);
    await p.getByLabel("Phone (with country code)").fill(`+25079${String(stamp).slice(-6)}9`);
    await p.getByLabel("Service being received").selectOption({ label: PROGRAM });
    const served = p.getByLabel("Consultant Who Served This Client");
    await served.selectOption((await served.locator("option").nth(1).getAttribute("value"))!);
    await p.getByLabel("Actual current stage").selectOption("ELIGIBILITY_REVIEW");
    await p.getByRole("button", { name: "Register existing client" }).click();
    await expect(p.getByRole("status").filter({ hasText: "open at Eligibility review" })).toBeVisible();
    await k.close();
  });
});

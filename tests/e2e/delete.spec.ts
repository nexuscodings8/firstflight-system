import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";
import { sql } from "./db";

// Administrators can permanently delete what has nothing to keep (spam sign-ups, duplicates, test records, unused
// content); anything with money, contracts, accounting or real work attached is refused with the reason.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();

async function as(browser: Browser, email: string, password = PW) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  for (const pw of [password, "NewPass-2026-ok"]) { // password.spec changes the content manager's password
    await page.goto(loginPath(email));
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(pw);
    await page.getByRole("button", { name: "Sign in" }).click();
    if (await page.waitForURL(notLogin, { timeout: 8000 }).then(() => true, () => false)) break;
  }
  return { page, close: () => ctx.close() };
}
const ok = (p: Page, t: string | RegExp) => expect(p.getByRole("status").filter({ hasText: t }).first()).toBeVisible();
const alert = (p: Page, t: string | RegExp) => expect(p.getByRole("alert").filter({ hasText: t }).first()).toBeVisible();
const userCount = async (email: string) => Number((await sql<{ n: number }>("select count(*) n from users where email = $1", [email]))[0].n);
async function openAccount(p: Page, email: string) {
  await p.goto(`/staff/users?q=${encodeURIComponent(email)}`);
  const row = p.locator("li", { hasText: email }).first();
  await row.getByText(/^Manage /).click();
  await row.getByTestId("delete-account").locator("summary").click();
  return row;
}

test.describe.serial("administrators delete where necessary", () => {
  test.describe.configure({ timeout: 150_000 });
  const spam = { email: `spam-${stamp}@example.test`, password: "Spam-Account-2026" };

  test("a spam sign-up is deleted after typing its email; its history lines stay", async ({ browser }) => {
    const c = await (await browser.newContext()).newPage();
    await c.goto("/register");
    await c.getByLabel("Full name").fill(`Spam Bot ${stamp}`);
    await c.getByLabel("Email").fill(spam.email);
    await c.getByLabel("Phone").fill(`+25079${String(stamp).slice(-7)}`);
    await c.getByLabel("Create Password").fill(spam.password);
    await c.getByLabel("Confirm Password").fill(spam.password);
    await c.getByRole("button", { name: "Create account" }).click();
    await c.waitForURL(/\/portal/);
    await c.context().close();
    const [{ id }] = await sql<{ id: string }>("select id from users where email = $1", [spam.email]);
    const historyBefore = Number((await sql<{ n: number }>("select count(*) n from activities where actor_id = $1 or entity_id = $1", [id]))[0].n);

    const a = await as(browser, "admin@firstflight.test");
    const row = await openAccount(a.page, spam.email);
    await row.getByLabel(`Type ${spam.email} to confirm`).fill("wrong@example.test");
    await row.getByRole("button", { name: "Delete permanently" }).click();
    await alert(a.page, `Type ${spam.email} to confirm`);
    expect(await userCount(spam.email)).toBe(1);
    await row.getByLabel(`Type ${spam.email} to confirm`).fill(spam.email.toUpperCase());
    await row.getByRole("button", { name: "Delete permanently" }).click();
    await ok(a.page, "was permanently deleted. Its activity history is kept");
    expect(await userCount(spam.email)).toBe(0);
    // History is kept: earlier lines remain (no longer linked to the account) and the deletion is recorded.
    expect(Number((await sql<{ n: number }>("select count(*) n from activities where entity_id = $1", [id]))[0].n)).toBeGreaterThanOrEqual(historyBefore > 0 ? 1 : 0);
    const [del] = await sql<{ summary: string }>("select summary from activities where action = 'user.deleted' and entity_id = $1", [id]);
    expect(del.summary).toContain(spam.email);
    await a.close();
    const again = await (await browser.newContext()).newPage();
    await again.goto("/login");
    await again.getByLabel("Email").fill(spam.email);
    await again.getByLabel("Password", { exact: true }).fill(spam.password);
    await again.getByRole("button", { name: "Sign in" }).click();
    await expect(again.getByText("Email or password is incorrect.")).toBeVisible();
    await again.context().close();
  });

  test("an account with applications or payments can't be deleted: deactivate it instead", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    const row = await openAccount(a.page, "client@firstflight.test");
    await row.getByLabel("Type client@firstflight.test to confirm").fill("client@firstflight.test");
    await row.getByRole("button", { name: "Delete permanently" }).click();
    await alert(a.page, /can't be deleted: the account has \d+ applications?.*Deactivate the account instead/);
    expect(await userCount("client@firstflight.test")).toBe(1);
    await a.close();
  });

  test("a staff account created by mistake is deleted", async ({ browser }) => {
    const email = `mistake.${stamp}@example.test`;
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/users");
    await a.page.getByLabel("Full name").fill("Created By Mistake");
    await a.page.getByLabel("Email").fill(email);
    await a.page.getByLabel("Role").first().selectOption("FINANCE");
    await a.page.getByRole("button", { name: "Create account" }).click();
    await ok(a.page, "Account created for Created By Mistake");
    const row = await openAccount(a.page, email);
    await row.getByLabel(`Type ${email} to confirm`).fill(email);
    await row.getByRole("button", { name: "Delete permanently" }).click();
    await ok(a.page, "was permanently deleted. Its activity history is kept");
    expect(await userCount(email)).toBe(0);
    await a.close();
  });

  test("a duplicate application without money or contract is deleted; one with invoices can't be", async ({ browser }) => {
    // A duplicate: an existing client registered at Eligibility review (no invoice yet).
    const k = await as(browser, "consultant@firstflight.test");
    const dup = { name: `Duplicate Client ${stamp}`, email: `dup-${stamp}@example.test` };
    await k.page.goto("/staff/clients/new?existing=1");
    await k.page.getByLabel("Full name").fill(dup.name);
    await k.page.getByLabel("Email", { exact: true }).fill(dup.email);
    await k.page.getByLabel("Phone (with country code)").fill(`+25078${String(stamp).slice(-7)}`);
    await k.page.getByLabel("Service being received").selectOption({ label: "Warehouse order picker (Netherlands)" });
    const served = k.page.getByLabel("Consultant Who Served This Client");
    await served.selectOption((await served.locator("option", { hasText: "Sandrine Umutoni" }).getAttribute("value"))!);
    await k.page.getByLabel("Actual current stage").selectOption("ELIGIBILITY_REVIEW");
    await k.page.getByRole("button", { name: "Register existing client" }).click();
    await ok(k.page, /open at Eligibility review/);
    await k.page.getByRole("link", { name: "Open the application" }).click();
    await k.page.waitForURL(/\/staff\/applications\//);
    const path = new URL(k.page.url()).pathname, appId = path.split("/").pop()!;
    await expect(k.page.getByTestId("delete-application")).toHaveCount(0); // administrators only
    await k.close();
    const [{ reference }] = await sql<{ reference: string }>("select reference from applications where id = $1", [appId]);

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(path);
    await a.page.getByTestId("delete-application").locator("summary").click();
    await a.page.getByLabel(`Type ${reference} to confirm`).fill(reference);
    await a.page.getByRole("button", { name: "Delete permanently" }).click();
    await a.page.waitForURL(/\/staff\/applications\?deleted=/);
    await ok(a.page, `Application ${reference} was permanently deleted`);
    expect((await sql("select id from applications where id = $1", [appId])).length).toBe(0);
    expect((await sql("select id from checklist_items where application_id = $1", [appId])).length).toBe(0);
    const [del] = await sql<{ summary: string }>("select summary from activities where action = 'application.deleted' and entity_id = $1", [appId]);
    expect(del.summary).toContain(reference);
    // The client now has nothing left, so their account can go too.
    const row = await openAccount(a.page, dup.email);
    await row.getByLabel(`Type ${dup.email} to confirm`).fill(dup.email);
    await row.getByRole("button", { name: "Delete permanently" }).click();
    await ok(a.page, "was permanently deleted. Its activity history is kept");

    // An application with money attached (here an earlier payment) explains why it can't be deleted, and offers no
    // delete form.
    const [other] = await sql<{ id: string }>("select id from applications order by created_at limit 1");
    const hp = `hp-${stamp}`;
    await sql("insert into historical_payments (id, application_id, amount, currency, method, reference, paid_at, created_by_id) select $1, $2, 100, 'USD', 'CASH', $3, now(), id from users where role = 'ADMIN' limit 1", [hp, other.id, `OLD-${stamp}`]);
    try {
      await a.page.goto(`/staff/applications/${other.id}`);
      await a.page.getByTestId("delete-application").locator("summary").click();
      await expect(a.page.getByTestId("delete-blocked")).toContainText(/can't be deleted because it has 1 earlier payment/);
      await expect(a.page.getByTestId("delete-application").getByRole("button", { name: "Delete permanently" })).toHaveCount(0);
    } finally {
      await sql("delete from historical_payments where id = $1", [hp]);
    }
    await a.close();
  });

  test("spam enquiries are deleted by administrators only", async ({ browser, page }) => {
    await page.goto("/enquire?type=GENERAL");
    await page.getByLabel(/Full name|Your name|Name/).first().fill(`Spammer ${stamp}`);
    await page.getByLabel("Email").fill(`spammer-${stamp}@example.test`);
    await page.getByLabel(/message|question/i).first().fill("Cheap followers, click here");
    await page.getByRole("button", { name: /Send/ }).click();
    await expect(page).toHaveURL(/thanks/);
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto("/staff/enquiries?show=new");
    await expect(k.page.locator("article", { hasText: `Spammer ${stamp}` }).getByTestId("delete-enquiry")).toHaveCount(0);
    await k.close();
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/enquiries?show=new");
    const card = a.page.locator("article", { hasText: `Spammer ${stamp}` });
    await card.getByTestId("delete-enquiry").locator("summary").click();
    await card.getByLabel(/Yes, delete this enquiry/).check();
    await card.getByRole("button", { name: "Delete permanently" }).click();
    await ok(a.page, "Enquiry deleted.");
    expect((await sql("select id from enquiries where email = $1", [`spammer-${stamp}@example.test`])).length).toBe(0);
    await a.close();
  });

  test("published content: administrators can delete it if unused; content managers can only archive it", async ({ browser }) => {
    const name = `Testimonial ${stamp}`;
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/content/testimonials/new");
    await a.page.getByLabel(/^Client name/).fill(name);
    await a.page.getByLabel(/^Service/).selectOption({ label: "Study Abroad" });
    await a.page.getByLabel(/^What they said/).fill("Test content, to be removed.");
    await a.page.getByLabel("The client gave written consent to publish this").check();
    await a.page.getByRole("button", { name: "Create testimonial" }).click();
    await a.page.waitForURL(/created=1/);
    await a.page.getByRole("button", { name: "Publish" }).click();
    await expect(a.page.locator("main").getByText("Published", { exact: true }).first()).toBeVisible();
    const url = a.page.url();

    const cm = await as(browser, "content@firstflight.test");
    await cm.page.goto(url);
    await expect(cm.page.getByTestId("admin-delete-content")).toHaveCount(0);
    await cm.close();

    await a.page.getByTestId("admin-delete-content").locator("summary").click();
    await a.page.getByLabel(`Type “${name}” to confirm`).fill("something else");
    await a.page.getByRole("button", { name: `Delete "${name}" permanently` }).click();
    await alert(a.page, "Type the name exactly");
    await a.page.getByLabel(`Type “${name}” to confirm`).fill(name);
    await a.page.getByRole("button", { name: `Delete "${name}" permanently` }).click();
    await a.page.waitForURL(/deleted=/);
    expect((await sql("select id from testimonials where client_name = $1", [name])).length).toBe(0);

    // A country used by listings and applications is refused, with the reason.
    const [country] = await sql<{ id: string; name: string }>("select c.id, c.name from countries c where exists (select 1 from universities u where u.country_id = c.id) and c.status = 'PUBLISHED' limit 1");
    await a.page.goto(`/staff/content/countries/${country.id}`);
    await a.page.getByTestId("admin-delete-content").locator("summary").click();
    await a.page.getByLabel(`Type “${country.name}” to confirm`).fill(country.name);
    await a.page.getByRole("button", { name: `Delete "${country.name}" permanently` }).click();
    await alert(a.page, "still used elsewhere");
    expect((await sql("select id from countries where id = $1", [country.id])).length).toBe(1);
    await a.close();
  });
});

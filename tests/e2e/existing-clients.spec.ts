import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";
import { sql } from "./db";

// Registered clients go to Available clients (for the consultants holding the service) until one takes them.
// Existing clients served before the platform are registered without documents or payment evidence; what is
// missing is added later, and previous payments wait for Finance before they count.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const PDF = { name: "record.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF") };
const PROGRAM = "MSc Data Science, University of Manitoba";
const JOB = "Warehouse order picker (Netherlands)";
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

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
const ok = (p: Page, t: string | RegExp) => expect(p.getByRole("status").filter({ hasText: t }).first()).toBeVisible();
const alert = (p: Page, t: string | RegExp) => expect(p.getByRole("alert").filter({ hasText: t }).first()).toBeVisible();
const appOf = async (email: string) => (await sql<{ id: string; reference: string; consultant_id: string | null; stage: string; origin: string; service: string }>("select a.id, a.reference, a.consultant_id, a.stage, a.origin, a.service from applications a join users u on u.id = a.client_id where u.email = $1", [email]));
const count = async (q: string, args: unknown[]) => Number((await sql<{ n: number }>(q, args))[0].n);
const card = (p: Page, name: string) => p.locator("li, article, .card").filter({ hasText: name }).filter({ has: p.getByRole("button", { name: "Assign to myself" }) }).first();

test.describe.serial("registered clients and existing clients' records", () => {
  test.describe.configure({ timeout: 150_000 });
  test.beforeEach(async () => { await sql("delete from rate_limits"); });
  const fresh = { name: `New Registered ${stamp}`, email: `newreg-${stamp}@example.test`, phone: `+25078${String(stamp).slice(-7)}` };
  const old = { name: `Served Before ${stamp}`, email: `served-${stamp}@example.test`, phone: `+25072${String(stamp).slice(-7)}` };

  test("1, 4, 5, 6: a consultant's new client goes to Available clients; one consultant takes it, the other is too late", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto("/staff/clients/new");
    // New clients: no historical document or payment fields (their documents follow the normal checklist).
    await expect(k.page.getByLabel(/^Signed contract/)).toHaveCount(0);
    await expect(k.page.getByTestId("previous-payment")).toHaveCount(0);
    await k.page.getByLabel("Full name").fill(fresh.name);
    await k.page.getByLabel("Email", { exact: true }).fill(fresh.email);
    await k.page.getByLabel("Phone (with country code)").fill(fresh.phone);
    await k.page.getByLabel("Service the client is applying for").selectOption({ label: PROGRAM });
    await k.page.getByRole("button", { name: "Create client account" }).click();
    await ok(k.page, /It's in Available clients until a consultant takes it/);
    const [a] = await appOf(fresh.email);
    expect(a.consultant_id).toBeNull();
    expect(await count("select count(*) n from assignment_history where application_id = $1", [a.id])).toBe(0);

    // Both consultants holding Study Abroad see it straight away.
    const y = await as(browser, "consultant2@firstflight.test");
    await y.page.goto("/staff/available");
    await k.page.goto("/staff/available");
    await expect(card(y.page, a.reference)).toBeVisible();
    await expect(card(k.page, a.reference)).toBeVisible();
    // Yves takes it first, while Sandrine still has it on screen: her click comes too late.
    await card(y.page, a.reference).getByRole("button", { name: "Assign to myself" }).click();
    await ok(y.page, `${a.reference} is now assigned to you`);
    await card(k.page, a.reference).getByRole("button", { name: "Assign to myself" }).click();
    await alert(k.page, `Too late: ${a.reference} has already been assigned to Yves Ndayisaba`);
    await y.page.goto("/staff/available");
    await expect(y.page.getByText(a.reference)).toHaveCount(0);
    await y.page.goto(`/staff/applications?q=${a.reference}`);
    await expect(y.page.getByText(a.reference).first()).toBeVisible();
    await k.page.goto("/staff/available");
    await expect(k.page.getByText(a.reference)).toHaveCount(0);
    expect((await appOf(fresh.email))[0].consultant_id).not.toBeNull();
    expect(await count("select count(*) n from assignment_history where application_id = $1", [a.id])).toBe(1);
    await y.close(); await k.close();
  });

  test("2, 3, 8, 9: an existing client is registered with no documents and a payment without proof; it waits for Finance", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto("/staff/clients/new?existing=1");
    await k.page.getByLabel("Full name").fill(old.name);
    await k.page.getByLabel("Email", { exact: true }).fill(old.email);
    await k.page.getByLabel("Phone (with country code)").fill(old.phone);
    await k.page.getByLabel("Service being received").selectOption({ label: JOB });
    const served = k.page.getByLabel("Consultant Who Served This Client");
    await served.selectOption((await served.locator("option", { hasText: "Sandrine Umutoni" }).getAttribute("value"))!);
    await k.page.getByLabel("Actual current stage").selectOption("PROCESSING");
    await expect(k.page.getByTestId("stage-needs")).toContainText("Everything is optional");
    await expect(k.page.getByLabel(/^Signed contract/)).not.toHaveAttribute("required", "");
    await k.page.getByLabel("Currency").selectOption("EUR");
    const pay = k.page.getByTestId("previous-payment").first();
    await pay.getByLabel("Amount").fill("600");
    await pay.getByLabel("Date paid").fill(daysAgo(60));
    await pay.getByLabel(/^Paid by|Method/).selectOption("CASH");
    await k.page.getByRole("button", { name: "Register existing client" }).click();
    await ok(k.page, /open at Processing\. It's in Available clients until a consultant takes it/);
    const [a] = await appOf(old.email);
    expect(a).toMatchObject({ consultant_id: null, stage: "PROCESSING", origin: "EXISTING", service: "WORK" });
    const hp = await sql<{ reference: string; status: string; evidence_file_id: string | null; payment_id: string | null }>("select reference, status, evidence_file_id, payment_id from historical_payments where application_id = $1", [a.id]);
    expect(hp).toEqual([{ reference: `${a.reference}-PREV1`, status: "PENDING", evidence_file_id: null, payment_id: null }]);
    // Not an approved transaction: no payment, receipt or accounting entry yet.
    expect(await count("select count(*) n from payments p join invoices i on i.id = p.invoice_id where i.application_id = $1", [a.id])).toBe(0);
    expect(await count("select count(*) n from contracts where application_id = $1", [a.id])).toBe(0);
    // In Available clients for Work Abroad consultants only.
    await k.page.goto("/staff/available");
    await expect(card(k.page, a.reference)).toContainText("existing client");
    const y = await as(browser, "consultant2@firstflight.test");
    await y.page.goto("/staff/available");
    await expect(y.page.getByText(a.reference)).toHaveCount(0);
    await y.close();
    await card(k.page, a.reference).getByRole("button", { name: "Assign to myself" }).click();
    await ok(k.page, `${a.reference} is now assigned to you`);
    await k.close();
  });

  test("7, 12: missing records are added later, each once, with their status", async ({ browser }) => {
    const [a] = await appOf(old.email);
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(`/staff/applications/${a.id}`);
    const panel = k.page.getByTestId("previous-records");
    await expect(panel.getByTestId("record-CONTRACT").getByTestId("record-status")).toHaveText("Not yet uploaded");
    await expect(panel.getByTestId("record-OFFER_LETTER").getByTestId("record-status")).toHaveText("Not applicable");
    await expect(panel.getByTestId("record-VISA").getByTestId("record-status")).toHaveText("Not applicable");
    const p1 = panel.getByTestId("previous-payment-record").first();
    await expect(p1.getByTestId("record-status")).toHaveText("Pending verification");
    await expect(p1.getByTestId("evidence-status")).toHaveText("not yet uploaded");
    await expect(p1).toContainText("No receipt or transaction number was available");

    await panel.locator("summary", { hasText: "Add the signed contract" }).click();
    await panel.getByLabel("File (PDF, JPG or PNG)").setInputFiles(PDF);
    await panel.getByLabel("Date it was signed").fill(daysAgo(50));
    await panel.getByRole("button", { name: "Add signed contract" }).click();
    await ok(k.page, `Signed contract added to ${a.reference}`);
    await expect(panel.getByTestId("record-CONTRACT").getByTestId("record-status")).toHaveText("Available");
    await expect(panel.getByText("Add the signed contract")).toHaveCount(0);

    await p1.locator("summary", { hasText: "Add evidence" }).click();
    await p1.getByLabel(/^Evidence/).setInputFiles(PDF);
    await p1.getByRole("button", { name: "Add evidence" }).click();
    await ok(k.page, `Evidence added to payment ${a.reference}-PREV1`);
    await expect(panel.getByTestId("previous-payment-record").first().getByTestId("evidence-status")).toHaveText("available");
    await expect(panel.getByTestId("previous-payment-record").first().getByTestId("record-status")).toHaveText("Pending verification");

    await panel.locator("summary", { hasText: "Record a previous payment" }).click();
    await panel.getByLabel("Amount").fill("300");
    await panel.getByLabel("Currency").selectOption("EUR");
    await panel.getByLabel("Date paid").fill(daysAgo(40));
    await panel.getByLabel("Paid by").selectOption("MOBILE_MONEY");
    await panel.getByLabel("Reference (if known)").fill(`MOMO-${stamp}`);
    await panel.getByRole("button", { name: "Record payment" }).click();
    await ok(k.page, `Previous payment MOMO-${stamp} recorded`);
    await expect(panel.getByTestId("previous-payment-record")).toHaveCount(2);
    // The same reference can't be recorded twice.
    await panel.getByLabel("Amount").fill("300");
    await panel.getByLabel("Date paid").fill(daysAgo(40));
    await panel.getByLabel("Paid by").selectOption("MOBILE_MONEY");
    await panel.getByLabel("Reference (if known)").fill(`MOMO-${stamp}`);
    await panel.getByRole("button", { name: "Record payment" }).click();
    await alert(k.page, `Reference MOMO-${stamp} is already recorded`);
    // One contract, one evidence file per payment, two previous payments.
    expect(await count("select count(*) n from contracts where application_id = $1", [a.id])).toBe(1);
    expect(await count("select count(*) n from case_files where application_id = $1 and kind = 'PAYMENT_EVIDENCE'", [a.id])).toBe(1);
    expect(await count("select count(*) n from historical_payments where application_id = $1", [a.id])).toBe(2);
    expect(await count("select count(*) n from users where email = $1", [old.email])).toBe(1);
    expect(await count("select count(*) n from applications a join users u on u.id = a.client_id where u.email = $1", [old.email])).toBe(1);
    // Registering the same client again is refused instead of creating a duplicate.
    await k.page.goto("/staff/clients/new?existing=1");
    await k.page.getByLabel("Full name").fill(old.name);
    await k.page.getByLabel("Email", { exact: true }).fill(old.email);
    await k.page.getByLabel("Phone (with country code)").fill(old.phone);
    await k.page.getByLabel("Service being received").selectOption({ label: JOB });
    const served = k.page.getByLabel("Consultant Who Served This Client");
    await served.selectOption((await served.locator("option", { hasText: "Sandrine Umutoni" }).getAttribute("value"))!);
    await k.page.getByLabel("Actual current stage").selectOption("PROCESSING");
    await k.page.getByRole("button", { name: "Register existing client" }).click();
    await alert(k.page, "already has an account with this email");
    await k.close();
  });

  test("10: Finance verifies a previous payment later; only then does it count, with no duplicate invoice", async ({ browser }) => {
    const [a] = await appOf(old.email);
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto(`/staff/applications/${a.id}`);
    const rows = f.page.getByTestId("schedule-row");
    await rows.first().waitFor();
    await rows.nth(0).getByLabel(/Paid before the platform/).check();
    await f.page.getByRole("button", { name: "Confirm schedule and issue the first invoice" }).click();
    await f.page.waitForTimeout(800);
    await f.page.reload();
    const hp = f.page.getByTestId("historical-payment").filter({ hasText: `${a.reference}-PREV1` });
    await hp.getByRole("button", { name: "Validate payment" }).click();
    await ok(f.page, /Validated against instalment 1/);
    const [h] = await sql<{ status: string; payment_id: string | null }>("select status, payment_id from historical_payments where reference = $1", [`${a.reference}-PREV1`]);
    expect(h.status).toBe("VALIDATED");
    expect(h.payment_id).not.toBeNull();
    // The other one is still only recorded, not approved.
    const [h2] = await sql<{ status: string; payment_id: string | null }>("select status, payment_id from historical_payments where reference = $1", [`MOMO-${stamp}`]);
    expect(h2).toEqual({ status: "PENDING", payment_id: null });
    expect(await count("select count(*) n from invoices where application_id = $1 and description like '%(paid before the platform)%'", [a.id])).toBe(1);
    await f.page.goto(`/staff/applications/${a.id}`);
    await expect(f.page.getByTestId("previous-records").getByTestId("previous-payment-record").first().getByTestId("record-status")).toHaveText("Available");
    await f.close();
  });
});

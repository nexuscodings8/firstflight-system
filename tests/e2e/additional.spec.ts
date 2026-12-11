import path from "node:path";
import { loginPath, notLogin } from "./portal";
import { expect, test, type Browser, type Page } from "@playwright/test";

// Additional client requirements: assignment notices that resolve themselves, live notifications for every role,
// signing the contract at the office, and the controlled refund process.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const who = { name: "Grace Ingabire", email: `grace-${stamp}@example.test`, phone: `+25078${String(stamp).slice(-7)}`, password: "Grace-Pass-2026!" };
const PDF = path.join(__dirname, "sample.pdf");
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const LIVE = { timeout: 20_000 };

async function as(browser: Browser, email: string, password = PW) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(loginPath(email));
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(notLogin);
  return { page, close: () => ctx.close() };
}
const ok = (p: Page, t: string | RegExp) => expect(p.getByRole("status").filter({ hasText: t }).first()).toBeVisible();
const alert = (p: Page, t: string | RegExp) => expect(p.getByRole("alert").filter({ hasText: t }).first()).toBeVisible();
const live = (p: Page, t: string | RegExp) => expect(p.getByTestId("live-notice").filter({ hasText: t }).first()).toBeVisible(LIVE);
const unread = (p: Page) => p.evaluate(() => Number(document.documentElement.dataset.unread ?? "-1"));

test.describe.serial("additional requirements: assignment, live notices, office contract, controlled refund", () => {
  test.describe.configure({ timeout: 120_000 });
  let activation = "", portalPath = "", staffPath = "", reference = "", refundId = "";

  test("assignment: the client's waiting notice and the consultants' Available notice resolve on assignment, live", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/clients/new");
    await a.page.getByLabel("Full name").fill(who.name);
    await a.page.getByLabel("Email", { exact: true }).fill(who.email);
    await a.page.getByLabel("Phone (with country code)").fill(who.phone);
    await a.page.getByLabel("Service the client is applying for").selectOption({ label: "MSc Data Science, University of Manitoba" });
    await a.page.getByRole("button", { name: "Create client account" }).click();
    await ok(a.page, /Available clients until a consultant takes it/);
    activation = (await a.page.getByTestId("activation-link").textContent())!.trim();
    await a.close();

    // Consultant (Study): the Available clients notice stays on every page, its count matching the list.
    const k2 = await as(browser, "consultant2@firstflight.test");
    await k2.page.goto("/staff/available");
    const before = Number(await k2.page.getByTestId("available-count").textContent());
    await expect(k2.page.getByTestId("available-client")).toHaveCount(before);
    const card = k2.page.getByTestId("available-client").filter({ hasText: who.name });
    reference = (await card.textContent())!.match(/FF-SA-\d{4}-\d{4}/)![0];
    await k2.page.goto("/staff/applications");
    await expect(k2.page.getByTestId("available-notice")).toContainText(`${before} client`);

    // The client, unassigned, sees the waiting message and its notice.
    const ctx = await browser.newContext();
    const c = await ctx.newPage();
    await c.goto(new URL(activation).pathname + new URL(activation).search);
    await c.getByLabel("Create Password", { exact: true }).fill(who.password);
    await c.getByLabel("Confirm Password", { exact: true }).fill(who.password);
    await c.getByRole("button", { name: "Activate and sign in" }).click();
    await c.waitForURL(/\/portal/);
    await c.goto("/portal/applications");
    await c.getByRole("link", { name: new RegExp(reference) }).first().click();
    await c.waitForURL(/\/portal\/applications\//);
    portalPath = new URL(c.url()).pathname;
    await expect(c.getByTestId("awaiting-assignment")).toHaveText("Your application has been received. You will be assigned to a consultant soon.");
    await expect(c.getByTestId("consultant-card").getByTestId("section-notice").filter({ hasText: "You will be assigned to a consultant soon" })).toBeVisible();
    const unreadBefore = await unread(c);

    // Another consultant who handles Study was told too.
    const k1 = await as(browser, "consultant@firstflight.test");
    await k1.page.goto("/staff/notifications?show=all");
    await expect(k1.page.locator("li", { hasText: reference }).filter({ hasText: "New client available" })).toHaveCount(1);

    // Assignment: the client's page updates without a reload, and the waiting notice is gone everywhere.
    await k2.page.goto("/staff/available");
    await k2.page.getByTestId("available-client").filter({ hasText: who.name }).getByRole("button", { name: "Assign to myself" }).click();
    await ok(k2.page, /is now assigned to you/);
    await live(c, "Consultant assigned");
    await expect(c.getByTestId("consultant-details")).toContainText("Yves Ndayisaba", LIVE);
    await expect(c.getByTestId("awaiting-assignment")).toHaveCount(0);
    expect(await unread(c)).toBeGreaterThanOrEqual(unreadBefore); // the new notice replaced the resolved one
    await c.getByTestId("live-notice").filter({ hasText: "Consultant assigned" }).getByRole("link", { name: "Open" }).click();
    await expect(c).toHaveURL(new RegExp(`${portalPath}#consultant`));
    await c.goto("/portal/notifications");
    await expect(c.getByText("You will be assigned to a consultant soon")).toHaveCount(0);
    await expect(c.getByText(/Yves Ndayisaba has been assigned to your application/)).toBeVisible();

    // The other consultants' notices for this client are resolved; the Available count went down with the list.
    await k1.page.reload();
    await expect(k1.page.locator("li", { hasText: reference }).filter({ hasText: "New client available" })).toHaveCount(0);
    await k2.page.goto("/staff/available");
    await expect(k2.page.getByTestId("available-client").filter({ hasText: who.name })).toHaveCount(0);
    const after = await k2.page.getByTestId("available-client").count();
    expect(after).toBe(before - 1);
    if (after) await expect(k2.page.getByTestId("available-count")).toHaveText(String(after));
    else await expect(k2.page.getByTestId("available-notice")).toHaveCount(0);
    await k1.close(); await k2.close(); await ctx.close();
  });

  test("office contract: the client chooses the office; the consultant is told live, uploads it, and it counts as signed", async ({ browser }) => {
    const k2 = await as(browser, "consultant2@firstflight.test");
    await k2.page.goto("/staff/applications");
    await k2.page.getByRole("link", { name: new RegExp(reference) }).first().click();
    await k2.page.waitForURL(/\/staff\/applications\//);
    staffPath = new URL(k2.page.url()).pathname;
    await k2.page.getByLabel("Stage", { exact: true }).selectOption("INITIAL_PAYMENT");
    await k2.page.getByRole("button", { name: "Save progress" }).click();
    await ok(k2.page, "moved to Initial invoice and payment");

    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto(staffPath);
    await f.page.getByRole("button", { name: "Confirm schedule and issue the first invoice" }).click();
    await ok(f.page, /Invoiced now: INV-/);
    await f.page.reload();
    const first = f.page.locator("li", { hasText: "Instalment 1 of 2: Application fee" }).first();
    await first.getByText(/Record a payment on/).click();
    await first.getByLabel("Amount", { exact: true }).fill("450");
    await first.getByLabel("Payment reference", { exact: true }).fill(`AF-${stamp}`);
    await first.getByLabel("Date paid").fill(today());
    await first.getByRole("button", { name: "Record payment and issue receipt" }).click();
    await expect(first.getByRole("link", { name: /^Receipt RC-/ })).toBeVisible();
    await f.close();

    const c = await as(browser, who.email, who.password);
    await c.page.goto(portalPath);
    const choice = c.page.getByTestId("contract-choice");
    await expect(choice.getByRole("button", { name: "Sign Contract Online" })).toBeVisible();
    await k2.page.goto("/staff/contracts"); // the consultant is on another page when the client chooses
    await choice.getByRole("button", { name: "Visit Office to Sign Contract" }).click();
    await ok(c.page, "you'll sign at the office");
    await expect(c.page.getByTestId("sign-mode")).toContainText("sign at the FIRST FLIGHT office");
    await live(k2.page, "Client will sign at the office");
    await expect(k2.page.getByTestId("office-waiting").filter({ hasText: reference })).toBeVisible(LIVE);

    // Manual contract area: select the client and application, upload the signed copy.
    const up = k2.page.getByRole("region", { name: "Upload a signed contract" });
    await up.getByLabel("Client and application").selectOption({ label: `${who.name} · ${reference} · chose office signing` });
    await up.getByLabel("Title").fill("Service contract signed at the office");
    await up.getByLabel("Date the client signed").fill(today());
    await up.getByLabel(/Scan or photo of the signed contract/).setInputFiles(PDF);
    await up.getByRole("button", { name: "Upload signed contract" }).click();
    await alert(k2.page, "Confirm the client signed this copy in person");
    await up.getByLabel("I confirm the client signed this copy in person.").check();
    await up.getByLabel(/Scan or photo of the signed contract/).setInputFiles(PDF);
    await up.getByRole("button", { name: "Upload signed contract" }).click();
    await ok(k2.page, "Signed contract uploaded");

    // The client is told, sees it in Contracts and can't sign online any more.
    await live(c.page, "Signed contract uploaded");
    await expect(c.page.locator("#contract").getByTestId("contract-method")).toContainText("Signed at the office", LIVE);
    await expect(c.page.getByRole("button", { name: /Sign Contract Online|Visit Office/ })).toHaveCount(0);
    const href = await c.page.locator("#contract").getByRole("link", { name: "Download" }).first().getAttribute("href");
    expect((await c.page.request.get(href!)).status()).toBe(200);
    await c.page.goto(`${portalPath}/contract`);
    await expect(c.page.getByText("Your contract is signed.")).toBeVisible();

    // Replace: the earlier copy is kept as a previous version.
    const mc = k2.page.getByTestId("manual-contract").filter({ hasText: reference });
    await mc.getByText("Replace or update the uploaded contract").click();
    await mc.getByLabel("Why it replaces the current copy").fill("Clearer scan with all pages");
    await mc.getByLabel("Date the client signed").fill(today());
    await mc.getByLabel(/Scan \(PDF, JPG or PNG\)/).setInputFiles(PDF);
    await mc.getByLabel("I confirm the client signed this copy in person.").check();
    await mc.getByRole("button", { name: "Upload new copy" }).click();
    await ok(k2.page, "earlier one is kept");
    await c.page.goto(portalPath);
    await expect(c.page.getByTestId("contract-history")).toContainText("Previous versions (1)");
    await k2.page.goto(staffPath);
    await expect(k2.page.getByLabel("Stage", { exact: true })).toHaveValue("PROCESSING");
    await c.close(); await k2.close();

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/activity?q=" + encodeURIComponent(reference));
    await expect(a.page.getByText(/uploaded the paper contract signed on/).first()).toBeVisible();
    await expect(a.page.getByText(/replaced the uploaded contract/).first()).toBeVisible();
    await a.close();
  });

  test("refund: no amount to choose; processing is suspended at once (screens and server); Finance and Admin are told live; a rejection restores the stage", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test"), a = await as(browser, "admin@firstflight.test");
    await f.page.goto("/staff"); await a.page.goto("/staff");
    // A consultant page loaded before the request, kept as it was (no live updates), to try a change afterwards.
    const k2 = await as(browser, "consultant2@firstflight.test");
    await k2.page.route("**/api/notifications/stream*", (r) => r.abort());
    await k2.page.goto(staffPath);

    const c = await as(browser, who.email, who.password);
    await c.page.goto(portalPath);
    await c.page.getByText("Request a refund or reapply").click();
    const form = c.page.locator("#refund-form");
    await expect(form.getByLabel("Amount asked for")).toHaveCount(0);
    await form.getByLabel("Reason").fill("I received a full scholarship elsewhere and no longer need the service.");
    await form.getByLabel(/I confirm this information is correct/).check();
    await form.getByLabel("Type your full name to sign").fill(who.name);
    await form.getByRole("button", { name: "Sign and submit" }).click();
    await ok(c.page, /pending initial review; processing of your application is suspended/);

    await live(f.page, "Refund request: initial review");
    await live(a.page, "Refund request: initial review");
    await a.page.getByTestId("live-notice").filter({ hasText: "Refund request: initial review" }).first().getByRole("link", { name: "Open" }).click();
    await expect(a.page).toHaveURL(/\/staff\/refunds/);

    // Server: the stale consultant page can't move the application on.
    await k2.page.getByLabel("Stage", { exact: true }).selectOption("GETTING_OFFER");
    await k2.page.getByRole("button", { name: "Save progress" }).click();
    await alert(k2.page, "Temporarily Suspended");
    await k2.page.unroute("**/api/notifications/stream*");
    await k2.page.reload();
    await expect(k2.page.getByTestId("hold-banner")).toContainText("Refund Request Pending Review – Application Processing Temporarily Suspended");
    await expect(k2.page.getByLabel("Stage", { exact: true })).toHaveCount(0);
    await c.page.reload();
    await expect(c.page.getByTestId("hold-banner")).toBeVisible();

    await f.page.goto("/staff/refunds");
    const card = f.page.getByTestId("refund-card").filter({ hasText: reference }).filter({ hasText: "full scholarship" });
    await expect(card.getByTestId("refund-paid")).toHaveText("$450"); // the approved first instalment; the unpaid one isn't counted
    await card.getByPlaceholder(/Reason \(shown to the client and consultant\)/).fill("Scholarship funds can't replace a signed service contract here.");
    await card.getByRole("button", { name: "Reject refund request" }).click();
    await ok(f.page, /active again at the same stage/);
    await live(c.page, "Refund request rejected");
    await k2.page.reload();
    await expect(k2.page.getByTestId("hold-banner")).toHaveCount(0);
    await expect(k2.page.getByLabel("Stage", { exact: true })).toHaveValue("PROCESSING");
    await c.close(); await f.close(); await a.close(); await k2.close();
  });

  test("refund accepted: application closed, signed form, correction, deductions and schedule, payment, confirmation", async ({ browser }) => {
    const c = await as(browser, who.email, who.password);
    await c.page.goto(portalPath);
    await c.page.getByText("Request a refund or reapply").click();
    const form = c.page.locator("#refund-form");
    await form.getByLabel("Reason").fill("My visa appointment was cancelled and I'm withdrawing.");
    await form.getByLabel(/I confirm this information is correct/).check();
    await form.getByLabel("Type your full name to sign").fill(who.name);
    await form.getByRole("button", { name: "Sign and submit" }).click();
    await ok(c.page, /pending initial review/);

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/refunds");
    const ac = a.page.getByTestId("refund-card").filter({ hasText: reference }).filter({ hasText: "visa appointment was cancelled" });
    refundId = (await ac.getAttribute("id"))!;
    await ac.getByRole("button", { name: "Accept refund request" }).click();
    await ok(a.page, /accepted. The client has been asked for the signed refund form/);

    await c.page.goto("/portal/refunds");
    const row = c.page.locator(`[id="${refundId}"]`);
    await expect(row.getByTestId("refund-step")).toContainText("Your refund request was accepted");
    // The pre-filled form: the client's own only.
    const pdf = await c.page.request.get(`/forms/refund-request/${refundId}`);
    expect(pdf.status()).toBe(200);
    expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
    const other = await as(browser, "client@firstflight.test");
    expect((await other.page.request.get(`/forms/refund-request/${refundId}`)).status()).toBe(404);
    // The remaining process is closed; the history stays.
    const k2 = await as(browser, "consultant2@firstflight.test");
    await k2.page.goto(staffPath);
    await expect(k2.page.getByTestId("closed-banner")).toBeVisible();
    await expect(k2.page.getByTestId("progress-current")).toContainText("Withdrawn"); // one current status; no form to change it

    // Signed form + supporting document.
    await row.getByLabel("Name on the account").fill(who.name);
    await row.getByLabel("Mobile money number, or bank and account number").fill("+250 788 123 456");
    await row.getByLabel(/Signed refund form/).setInputFiles(PDF);
    await row.getByLabel(/Supporting documents/).setInputFiles(PDF);
    await row.getByLabel(/I signed this refund form/).check();
    await row.getByRole("button", { name: "Submit the signed refund form" }).click();
    await ok(c.page, "Signed refund form submitted");

    // Final review: corrections first.
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/refunds");
    const fc = f.page.locator(`[id="${refundId}"]`);
    expect((await f.page.request.get(`/api/files/refund-signed/${refundId}`)).status()).toBe(200);
    expect((await k2.page.request.get(`/api/files/refund-signed/${refundId}`)).status()).toBe(404); // payout details: not for consultants
    await fc.getByRole("button", { name: "Start final review" }).click();
    await ok(f.page, "under final review");
    await fc.getByPlaceholder("What the client must correct").fill("Please sign on the signature line.");
    await fc.getByRole("button", { name: "Request corrections" }).click();
    await ok(f.page, /asked to correct/);
    await live(c.page, "Refund form: correction required");
    await expect(row.getByTestId("refund-step")).toContainText("Please sign on the signature line.", LIVE);
    await row.getByLabel("Name on the account").fill(who.name);
    await row.getByLabel("Mobile money number, or bank and account number").fill("+250 788 123 456");
    await row.getByLabel(/Signed refund form/).setInputFiles(PDF);
    await row.getByLabel(/I signed this refund form/).check();
    await row.getByRole("button", { name: "Resubmit the refund form" }).click();
    await ok(c.page, "Signed refund form submitted");

    // Approve with a deduction and a two-part schedule (it must add up to the final amount).
    await f.page.reload();
    await fc.getByRole("button", { name: "Start final review" }).click();
    await ok(f.page, "under final review");
    await fc.getByLabel("Deduction 1 reason").fill("University application fee already paid");
    await fc.getByLabel("Deduction 1 amount").fill("50");
    await fc.getByLabel("Payment 1 amount").fill("200");
    await fc.getByLabel("Payment 1 date").fill(inDays(1));
    await fc.getByLabel("Payment 2 amount").fill("150");
    await fc.getByLabel("Payment 2 date").fill(inDays(7));
    await fc.getByRole("button", { name: "Approve for payment" }).click();
    await alert(f.page, "add up to 350.00, but the final refund is 400.00");
    await fc.getByLabel("Payment 2 amount").fill("200");
    await fc.getByRole("button", { name: "Approve for payment" }).click();
    await ok(f.page, /approved for payment: \$400/);
    await f.page.reload();
    await expect(fc.getByTestId("refund-breakdown")).toContainText("University application fee already paid");
    await expect(fc.getByTestId("refund-final")).toHaveText("$400");

    await c.page.reload();
    await expect(row.getByTestId("refund-step")).toContainText("University application fee already paid");
    await expect(row.getByTestId("refund-final")).toHaveText("$400");
    await expect(row).toContainText("Refund approved for payment");

    // Payment: two recorded payments complete it and issue the confirmation.
    await fc.getByRole("button", { name: "Start processing the payment" }).click();
    await ok(f.page, "being processed");
    await f.page.reload();
    await fc.getByLabel("Transfer reference").first().fill(`RFA-${stamp}`);
    await fc.getByLabel("Date paid").first().fill(today());
    await fc.getByRole("button", { name: "Record payment 1 as paid" }).click();
    await ok(f.page, "Payment 1 recorded");
    await f.page.reload();
    await fc.getByLabel("Transfer reference").first().fill(`RFB-${stamp}`);
    await fc.getByLabel("Date paid").first().fill(today());
    await fc.getByRole("button", { name: "Record payment 2 as paid" }).click();
    await ok(f.page, /completed. Refund confirmation RR-\d{4}-\d{4} issued/);
    await live(c.page, "Refund completed");
    await c.page.reload();
    await expect(row.getByText("Completed", { exact: true }).first()).toBeVisible();
    const receipt = await row.getByRole("link", { name: /Download refund confirmation RR-/ }).getAttribute("href");
    const r = await c.page.request.get(receipt!);
    expect(r.headers()["content-type"]).toBe("application/pdf");
    expect((await other.page.request.get(receipt!)).status()).toBe(404);
    await f.page.goto("/staff/finance/report");
    await expect(f.page.getByText(`RFA-${stamp}, RFB-${stamp}`)).toBeVisible();
    // Each refund payment is in the books (refunds to clients up, mobile money down).
    const rf = (await row.textContent())!.match(/RF-\d{4}-\d{4}/)![0];
    await f.page.goto(`/staff/accounting/journal?currency=RWF&source=REFUND_PAYOUT&q=${rf}&from=2020-01-01`);
    await expect(f.page.getByTestId("journal-entry")).toHaveCount(2);
    await expect(f.page.getByTestId("journal-entry").first()).toContainText("Refunds to clients");
    // Posted in RWF at the rate of the day paid; each keeps its original USD amount (400 USD in all).
    await expect(f.page.getByTestId("journal-totals")).toContainText(/debits [\d,]+\.00 RWF .* balanced/);
    await expect(f.page.getByTestId("journal-fx")).toHaveCount(2);
    const orig = (await f.page.getByTestId("journal-fx").allTextContents()).map((x) => Number(x.match(/Original ([\d,.]+) USD/)![1].replace(/,/g, "")));
    expect(orig.reduce((n, x) => n + x, 0)).toBe(400);

    await a.page.goto("/staff/activity?q=" + encodeURIComponent(reference));
    await expect(a.page.getByText(/approved RF-\d{4}-\d{4} \(FF-SA-\d{4}-\d{4}\) for payment: paid \$450, deductions \$50/).first()).toBeVisible();
    await expect(a.page.getByText(/suspended: refund request/).first()).toBeVisible();
    await c.close(); await a.close(); await f.close(); await k2.close(); await other.close();
  });
});

test("footer: the office location from Settings is shown on the website and in the dashboards", async ({ browser, page }) => {
  const a = await as(browser, "admin@firstflight.test");
  await a.page.goto("/staff/settings");
  const address = await a.page.getByLabel("Address").inputValue();
  const maps = await a.page.getByLabel("Google Maps link").inputValue();
  await expect(a.page.getByTestId("shell-location")).toContainText(address);
  await a.close();
  await page.goto("/");
  const loc = page.getByTestId("footer-location");
  await expect(loc.getByRole("heading", { name: "Location" })).toBeVisible();
  await expect(loc).toContainText(address);
  await expect(loc.getByRole("link", { name: "Open in Google Maps" })).toHaveAttribute("href", maps);
});

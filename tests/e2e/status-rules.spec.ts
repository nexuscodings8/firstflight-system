import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";
import { claimFromAvailable } from "./claim";
import { sql } from "./db";

// One current stage and status per application, the redesigned progress timeline, and the same answer in every portal.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const who = { name: "Status Rules Client", email: `status-${stamp}@example.test`, phone: `+25073${String(stamp).slice(-7)}`, password: "Status-Rules-2026!" };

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
const ok = (p: Page, t: string | RegExp) => expect(p.getByRole("status").filter({ hasText: t }).first()).toBeVisible();
const alert = (p: Page, t: string | RegExp) => expect(p.getByRole("alert").filter({ hasText: t }).first()).toBeVisible();
const step = (p: Page, stage: string) => p.locator(`ol[aria-label="Application progress"] li[data-stage="${stage}"]`);
const row = async (id: string) => (await sql<{ stage: string; status: string; completed_at: Date | null }>("select stage, status, completed_at from applications where id = $1", [id]))[0];

test.describe.serial("one current stage and status", () => {
  test.describe.configure({ timeout: 120_000 });
  let appId = "", appPath = "", activation = "";

  test("setup: an existing client at Eligibility review, assigned to the consultant", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto("/staff/clients/new?existing=1");
    await k.page.getByLabel("Full name").fill(who.name);
    await k.page.getByLabel("Email", { exact: true }).fill(who.email);
    await k.page.getByLabel("Phone (with country code)").fill(who.phone);
    await k.page.getByLabel("Service being received").selectOption({ label: "Warehouse order picker (Netherlands)" });
    const served = k.page.getByLabel("Consultant Who Served This Client");
    await served.selectOption((await served.locator("option", { hasText: "Sandrine Umutoni" }).getAttribute("value"))!);
    await k.page.getByLabel("Actual current stage").selectOption("ELIGIBILITY_REVIEW");
    await k.page.getByRole("button", { name: "Register existing client" }).click();
    await ok(k.page, /open at Eligibility review/);
    activation = (await k.page.getByTestId("activation-link").textContent())!.trim();
    await k.page.getByRole("link", { name: "Open the application" }).click();
    await k.page.waitForURL(/\/staff\/applications\//);
    appPath = new URL(k.page.url()).pathname;
    appId = appPath.split("/").pop()!;
    expect(await row(appId)).toMatchObject({ stage: "ELIGIBILITY_REVIEW", status: "ACTIVE" });
    await claimFromAvailable(k.page, who.email);
    await k.close();
    const c = await (await browser.newContext()).newPage();
    await c.goto(new URL(activation).pathname + new URL(activation).search);
    await c.getByLabel("Create Password", { exact: true }).fill(who.password);
    await c.getByLabel("Confirm Password", { exact: true }).fill(who.password);
    await c.getByRole("button", { name: "Activate and sign in" }).click();
    await c.waitForURL(/\/portal/);
  });

  test("conflicting combinations are refused by the server and by the database", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(appPath);
    // The form doesn't offer the Completed stage with another status; a tampered form is refused by the server.
    await expect(k.page.getByLabel("Stage", { exact: true }).locator('option[value="COMPLETED"]')).toHaveCount(0);
    await k.page.getByLabel("Stage", { exact: true }).evaluate((el: HTMLSelectElement) => { el.add(new Option("Completed", "COMPLETED")); el.value = "COMPLETED"; });
    await k.page.getByLabel("Status").selectOption("WITHDRAWN");
    await k.page.getByLabel(/Message to the client/).fill("Closing this application now.");
    await k.page.getByRole("button", { name: "Save progress" }).click();
    await alert(k.page, "The Completed stage goes only with the Completed status");
    await k.page.reload();
    await k.page.getByLabel("Stage", { exact: true }).evaluate((el: HTMLSelectElement) => { el.add(new Option("Completed", "COMPLETED")); el.value = "COMPLETED"; });
    await k.page.getByRole("button", { name: "Save progress" }).click(); // Active + Completed stage
    await alert(k.page, "The Completed stage goes only with the Completed status");
    expect(await row(appId)).toMatchObject({ stage: "ELIGIBILITY_REVIEW", status: "ACTIVE" });
    await k.close();
    // Even a direct database update can't create the contradiction.
    await expect(sql("update applications set status = 'WITHDRAWN', stage = 'COMPLETED' where id = $1", [appId])).rejects.toThrow(/applications_completed_stage_status/);
    await expect(sql("update applications set status = 'COMPLETED', stage = 'COMPLETED' where id = $1", [appId])).rejects.toThrow(/applications_completed_date/);
  });

  test("stopping replaces the status; the same stage stays current; every portal shows it", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(appPath);
    const stale = await as(browser, "consultant@firstflight.test"); // a second, soon outdated page
    await stale.page.goto(appPath);
    await k.page.getByLabel("Status").selectOption("WITHDRAWN");
    await k.page.getByLabel(/Message to the client/).fill("You asked us to stop; we can resume whenever you are ready.");
    await k.page.getByRole("button", { name: "Save progress" }).click();
    await ok(k.page, "closed as withdrawn");
    expect(await row(appId)).toMatchObject({ stage: "ELIGIBILITY_REVIEW", status: "WITHDRAWN", completed_at: null });
    await k.page.reload();
    await expect(k.page.getByTestId("track-status")).toHaveText("Stopped · Withdrawn");
    await expect(step(k.page, "ELIGIBILITY_REVIEW")).toHaveAttribute("data-state", "Stopped");
    await expect(k.page.locator('ol[aria-label="Application progress"] li[data-state="Stopped"]')).toHaveCount(1); // one current step
    await expect(step(k.page, "COMPLETED")).toHaveAttribute("data-state", "Not reached");

    // The outdated page can't apply its own change on top.
    await stale.page.getByLabel("Stage", { exact: true }).selectOption("INITIAL_PAYMENT");
    await stale.page.getByRole("button", { name: "Save progress" }).click();
    await alert(stale.page, "Someone else changed this application");
    expect((await row(appId)).status).toBe("WITHDRAWN");
    await stale.close();

    const c = await as(browser, who.email, who.password);
    await c.page.goto(`/portal/applications/${appId}`);
    await expect(c.page.getByTestId("track-status")).toHaveText("Stopped · Withdrawn");
    await expect(step(c.page, "ELIGIBILITY_REVIEW")).toHaveAttribute("data-state", "Stopped");
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(appPath);
    await expect(a.page.getByTestId("track-status")).toHaveText("Stopped · Withdrawn");
    await c.close(); await a.close(); await k.close();
  });

  test("a stopped application can only be resumed where it stopped (or the reason corrected by an administrator)", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(appPath);
    await expect(k.page.getByTestId("progress-stopped")).toBeVisible();
    await expect(k.page.getByText("Correct the closing reason")).toHaveCount(0); // administrators only
    await k.page.getByRole("button", { name: "Resume at Eligibility review" }).click();
    await ok(k.page, "resumed at Eligibility review");
    expect(await row(appId)).toMatchObject({ stage: "ELIGIBILITY_REVIEW", status: "ACTIVE" });
    await k.page.reload();
    await expect(k.page.getByTestId("track-status")).toHaveText("In progress");
    await expect(step(k.page, "ELIGIBILITY_REVIEW")).toHaveAttribute("data-state", "In progress");
    // History: earlier statuses are kept, only the last one is current.
    const hist = k.page.getByTestId("status-history");
    await expect(hist.getByTestId("status-history-current")).toHaveText("Active at Eligibility review");
    await expect(hist.getByTestId("status-history-row").filter({ hasText: "Status Active → Withdrawn" })).toHaveCount(1);
    await expect(hist.getByTestId("status-history-row").filter({ hasText: "Status Withdrawn → Active" })).toHaveCount(1);
    await k.close();
  });

  test("a completed application stays completed; only an administrator reopens it, with a reason", async ({ browser }) => {
    // Completing needs the payments and the contract; here the completion is recorded directly, as a finished case.
    await sql("update applications set status = 'COMPLETED', stage = 'COMPLETED', completed_at = now(3) where id = $1", [appId]);
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(appPath);
    await expect(k.page.getByTestId("progress-completed")).toContainText("Only an administrator can reopen or correct one");
    await expect(k.page.getByLabel("Status")).toHaveCount(0);
    await expect(k.page.getByTestId("track-status")).toHaveText("Completed");
    await expect(k.page.locator('ol[aria-label="Application progress"] li[data-state="Completed"]')).toHaveCount(9);
    await k.close();

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(appPath);
    await a.page.getByText("Reopen or correct this completed application").click();
    await a.page.getByLabel("New status").selectOption("ACTIVE");
    await a.page.getByLabel("Stage", { exact: true }).selectOption("FINAL_COLLECTION");
    await a.page.getByLabel("Reason (kept in the history)").fill("Completed by mistake: the visa is not collected yet.");
    await a.page.getByRole("button", { name: "Save correction" }).click();
    await ok(a.page, "reopened at Final collection");
    expect(await row(appId)).toMatchObject({ stage: "FINAL_COLLECTION", status: "ACTIVE", completed_at: null });
    await a.page.reload();
    await expect(a.page.getByTestId("status-history").getByTestId("status-history-row").filter({ hasText: "Status Completed → Active" })).toContainText("Completed by mistake");
    await a.close();
  });

  test("the timeline fits its panel, starts at the panel's left edge, and nothing overlaps", async ({ browser }, info) => {
    const c = await as(browser, who.email, who.password);
    for (const path of [`/portal/applications/${appId}`, "/portal"]) {
      await c.page.goto(path);
      const box = c.page.locator('section[aria-label="Application progress"]').first();
      const m = await box.evaluate((s) => {
        const r = s.getBoundingClientRect(), pad = parseFloat(getComputedStyle(s).paddingLeft);
        const items = [...s.querySelectorAll("ol li")].map((li) => li.getBoundingClientRect());
        const out = [...s.querySelectorAll("*")].filter((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.left < r.left - 0.5 || q.right > r.right + 0.5); }).length;
        const marker = s.querySelector("ol li > span.rounded-full")!.getBoundingClientRect();
        let overlap = 0;
        for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) { const a = items[i], b = items[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap++; }
        return { out, overlap, markerLeft: marker.left - r.left - s.clientLeft - pad, count: items.length };
      });
      expect(m.count).toBe(9);
      expect(m.out, `${info.project.name} ${path}: nothing outside the panel`).toBe(0);
      expect(m.overlap, `${info.project.name} ${path}: stages don't overlap`).toBe(0);
      expect(Math.abs(m.markerLeft), `${info.project.name} ${path}: first marker on the left edge`).toBeLessThan(1);
      for (const st of ["SUBMITTED", "FINAL_COLLECTION", "COMPLETED"]) await expect(step(c.page, st).locator("span.font-semibold").first()).toBeVisible();
    }
    await c.close();
  });
});

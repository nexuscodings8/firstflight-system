import { expect, test, type Page } from "@playwright/test";

// Layout checks on every screen size (desktop, phone, tablet): nothing spills sideways, the page heading
// is visible, and the floating help buttons and panels fit the screen.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

const PUBLIC = ["/", "/work", "/work/jobs", "/work/netherlands", "/study", "/study/search", "/visa", "/flights", "/news", "/contact", "/enquire", "/login", "/register"];

for (const path of PUBLIC) {
  test(`public page ${path} fits the screen`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
  });
}

test("a job page and a program page fit the screen", async ({ page }) => {
  await page.goto("/work/jobs");
  await page.locator("main a[href^='/work/']").filter({ hasText: /View job/i }).first().click();
  await expect(page.locator("h1")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  await page.goto("/study/search");
  await page.locator("main a[href^='/study/']").filter({ hasText: /program|View/i }).first().click();
  await expect(page.locator("h1")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

test("help buttons, assistant and WhatsApp picker fit the screen", async ({ page }) => {
  await page.goto("/work");
  await page.getByRole("button", { name: "Ask us" }).click();
  const chat = page.getByRole("dialog", { name: "FIRST FLIGHT assistant" });
  await expect(chat).toBeInViewport();
  await chat.getByLabel("Your question").fill("jobs in Canada");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByRole("link", { name: /\(Canada\)/ }).first()).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(1);
  await page.getByRole("button", { name: "Message us on WhatsApp" }).click();
  const wa = page.getByRole("dialog", { name: "Choose who to message on WhatsApp" });
  await expect(wa).toBeInViewport();
  await expect(wa.getByRole("link").first()).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+/);
});

test("expired promotions are not shown", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Expired promotion (test)")).toHaveCount(0);
});

test("the promotions banner fits the screen and shows one ad at a time", async ({ page }) => {
  await page.goto("/");
  const b = page.getByRole("region", { name: "Promotions" });
  await expect(b).toBeVisible();
  await expect(b.locator('[data-active="yes"]')).toHaveCount(1);
  await expect(b.locator('[data-active="yes"]').getByRole("heading")).toBeInViewport();
  const box = await b.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await expect(b.getByRole("button", { name: "Pause promotions" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

test("client portal and staff dashboard fit the screen", async ({ page }) => {
  for (const [email, home] of [["client@firstflight.test", /\/portal/], ["finance@firstflight.test", /\/staff/]] as const) {
    await page.goto("about:blank"); // leave the portal page (its own idle check would redirect it)
    await page.context().clearCookies();
    await page.goto(email.startsWith("client") ? "/login" : "/staff/login");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(PW);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((u) => !/\/login$/.test(u.pathname));
    await expect(page).toHaveURL(home);
    expect(await overflow(page)).toBeLessThanOrEqual(1);
    await page.goto(home.source.includes("portal") ? "/portal/applications" : "/staff/applications");
    await page.getByRole("link", { name: /FF-WA-\d{4}-0001/ }).first().click();
    await expect(page.locator("h1").first()).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(1);
  }
});

test("the application progress timeline fits its panel, starts at its left edge, and no stage is cut off or overlapped", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("client@firstflight.test");
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !/\/login$/.test(u.pathname));
  await page.goto("/portal/applications");
  await page.getByRole("link", { name: /FF-WA-\d{4}-0001/ }).first().click();
  const box = page.locator('section[aria-label="Application progress"]').first();
  await expect(box).toBeVisible();
  const m = await box.evaluate((s) => {
    const r = s.getBoundingClientRect(), pad = parseFloat(getComputedStyle(s).paddingLeft);
    const items = [...s.querySelectorAll("ol li")].map((li) => li.getBoundingClientRect());
    const out = [...s.querySelectorAll("*")].filter((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.left < r.left - 0.5 || q.right > r.right + 0.5); }).length;
    let overlap = 0;
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) { const a = items[i], b = items[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap++; }
    const marker = s.querySelector("ol li > span.rounded-full")!.getBoundingClientRect();
    const labels = [...s.querySelectorAll("ol li > span.font-semibold")].filter((e) => e.scrollWidth > e.clientWidth + 1).length; // cut-off text
    return { out, overlap, labels, count: items.length, markerLeft: marker.left - r.left - s.clientLeft - pad };
  });
  expect(m.count).toBeGreaterThanOrEqual(6);
  expect(m.out).toBe(0);
  expect(m.overlap).toBe(0);
  expect(m.labels).toBe(0);
  expect(Math.abs(m.markerLeft)).toBeLessThan(1);
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

// Every page in every role's menu fits the screen: nothing spills sideways (wide tables scroll inside their box).
for (const [email, login] of [["client@firstflight.test", "/login"], ["admin@firstflight.test", "/staff/login"], ["finance@firstflight.test", "/staff/login"], ["consultant@firstflight.test", "/staff/login"], ["content@firstflight.test", "/staff/login"]] as const) {
  test(`every menu page fits the screen: ${email.split("@")[0]}`, async ({ page }) => {
    test.setTimeout(180_000);
    // password.spec changes the content manager's password; whichever one is current works.
    for (const pw of [PW, "NewPass-2026-ok"]) {
      await page.goto(login);
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(pw);
      await page.getByRole("button", { name: "Sign in" }).click();
      if (await page.waitForURL((u) => !/\/login$/.test(u.pathname), { timeout: 8000 }).then(() => true, () => false)) break;
    }
    const links = await page.locator("#portal-menu a").evaluateAll((els) => els.map((e) => e.getAttribute("href")!));
    expect(links.length).toBeGreaterThan(5);
    const wide: string[] = [];
    for (const href of links) {
      await page.goto(href);
      await expect(page.locator("h1").first()).toBeVisible();
      if ((await overflow(page)) > 1) wide.push(href);
    }
    expect(wide, "pages wider than the screen").toEqual([]);
  });
}

test("the application page is organised in sections with an 'On this page' bar", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("client@firstflight.test");
  await page.getByLabel("Password").fill(PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !/\/login$/.test(u.pathname));
  await page.goto("/portal/applications");
  await page.getByRole("link", { name: /FF-WA-\d{4}-0001/ }).first().click();
  const jump = page.getByRole("navigation", { name: "On this page" });
  for (const name of ["Overview", "Progress and next steps", "Documents", "Payments and invoices", "Contracts and agreements", "Appointments and updates"]) {
    await expect(jump.getByRole("link", { name, exact: true })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 2, name, exact: true })).toHaveCount(1);
  }
  await jump.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(page).toHaveURL(/#sec-documents$/);
  await expect(page.getByRole("heading", { name: "Document checklist" })).toBeInViewport();
  expect(await overflow(page)).toBeLessThanOrEqual(1);
});

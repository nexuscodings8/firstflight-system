import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";

// Promotional ads: the animated banner under the main navigation, and its management.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const IMG = path.join(__dirname, "photo.png");
const d = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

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
async function visitor(browser: Browser, opts: Parameters<Browser["newContext"]>[0] = {}) {
  const ctx = await browser.newContext(opts);
  return { page: await ctx.newPage(), close: () => ctx.close() };
}
const ok = (p: Page, t: string | RegExp) => expect(p.getByRole("status").filter({ hasText: t }).first()).toBeVisible();
const alert = (p: Page, t: string | RegExp) => expect(p.getByRole("alert").filter({ hasText: t }).first()).toBeVisible();
const banner = (p: Page) => p.getByRole("region", { name: "Promotions" });
/** Brings the ad with this title into view using its indicator. */
async function showAd(p: Page, title: string) {
  await banner(p).getByRole("button", { name: new RegExp(`Show promotion \\d+ of \\d+: ${title}`) }).click();
  return banner(p).getByTestId("promo-slide").filter({ hasText: title });
}

test.describe.serial("promotional ads", () => {
  test.describe.configure({ timeout: 120_000 });
  const title = `Flight deals for students ${stamp}`;
  let adId = "";

  test("only Content managers and administrators manage ads", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto("/staff/ads");
    await expect(k.page).toHaveURL(/\/forbidden/);
    await k.close();
    for (const email of ["content@firstflight.test", "admin@firstflight.test"]) {
      const s = await as(browser, email);
      await expect(s.page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Promotional ads" })).toHaveCount(1);
      await s.close();
    }
  });

  test("create an ad: validated, saved inactive, previewed before publishing, invisible to visitors", async ({ browser }) => {
    const c = await as(browser, "content@firstflight.test");
    await c.page.goto("/staff/ads");
    const f = c.page.getByRole("region", { name: "Create an ad" });
    await f.getByLabel("Title").fill(title);
    await f.getByLabel("Short description").fill("Student fares to Canada and the UK with free date changes.");
    await f.getByLabel(/^Image/).setInputFiles(IMG);
    await f.getByLabel("Button (optional)").selectOption("Apply Now");
    await f.getByLabel("Display order").fill("0");
    await f.getByLabel("A service, campaign or application page").check();
    await f.getByLabel("Destination page or address").fill("javascript:alert(1)");
    await f.getByLabel("Start date").fill(d(0));
    await f.getByLabel(/^Expiry date/).fill(d(10));
    await f.getByRole("button", { name: "Create ad" }).click();
    await alert(c.page, "must be a page on this site");
    await f.getByLabel("Destination page or address").fill("/visa");
    await f.getByLabel(/^Expiry date/).fill(d(-2));
    await f.getByRole("button", { name: "Create ad" }).click();
    await alert(c.page, "The expiry date must be after the start date");
    await f.getByLabel(/^Expiry date/).fill(d(10));
    await f.getByRole("button", { name: "Create ad" }).click();
    await c.page.waitForURL(/\/staff\/ads\/[^/?]+\?created=1/);
    adId = new URL(c.page.url()).pathname.split("/").pop()!;
    await expect(c.page.getByTestId("ad-state")).toHaveText("Inactive");
    // The preview shows it exactly as in the banner, image included.
    const pv = c.page.getByTestId("ad-preview");
    await expect(pv.getByRole("heading", { name: title })).toBeVisible();
    await expect(pv.getByText("Apply Now")).toBeVisible();
    await expect(pv.getByTestId("promo-link")).toHaveAttribute("href", "/visa");
    expect((await c.page.request.get(`/api/promo-image/${adId}`)).status()).toBe(200);
    await c.page.goto(`/promotions/${adId}`);
    await expect(c.page.getByText(/Preview: inactive/)).toBeVisible();
    await c.close();

    const v = await visitor(browser);
    await v.page.goto("/");
    await expect(banner(v.page).getByText(title)).toHaveCount(0);
    expect((await v.page.request.get(`/api/promo-image/${adId}`)).status()).toBe(404);
    expect((await v.page.request.get(`/promotions/${adId}`)).status()).toBe(404);
    await v.close();
  });

  test("activated: it shows under the navigation, the card and its button lead to the destination", async ({ browser }) => {
    const c = await as(browser, "content@firstflight.test");
    await c.page.goto(`/staff/ads/${adId}`);
    await c.page.getByRole("button", { name: "Activate" }).click();
    await ok(c.page, "Activated. It now shows on the website.");
    await c.close();

    const v = await visitor(browser);
    await v.page.goto("/work");
    // Directly under the main navigation, on every public page.
    const hb = await v.page.locator("header").boundingBox(), bb = await banner(v.page).boundingBox();
    expect(Math.abs(bb!.y - (hb!.y + hb!.height))).toBeLessThan(2);
    const slide = await showAd(v.page, title);
    await expect(slide).toHaveAttribute("data-active", "yes");
    await expect(banner(v.page).getByRole("heading", { name: title })).toBeVisible();
    await expect(slide.locator("img")).toHaveAttribute("src", new RegExp(`/api/promo-image/${adId}`));
    expect((await v.page.request.get(`/api/promo-image/${adId}`)).status()).toBe(200);
    // Hidden slides are out of the keyboard order and hidden from screen readers.
    await expect(banner(v.page).locator('[data-testid="promo-slide"][data-active="no"]').first()).toHaveAttribute("aria-hidden", "true");
    await slide.getByText("Apply Now").click();
    await v.page.waitForURL(/\/visa$/);
    await v.close();
  });

  test("the banner slides on by itself, pauses on request, and stays still for reduced motion", async ({ browser }) => {
    const v = await visitor(browser);
    await v.page.goto("/");
    await v.page.mouse.move(5, 700);
    const b = banner(v.page);
    await expect(b).toHaveAttribute("data-running", "yes");
    const first = await b.locator('[data-active="yes"]').getAttribute("aria-label");
    await expect(b.locator('[data-active="yes"]')).not.toHaveAttribute("aria-label", first!, { timeout: 12_000 });
    // Next / previous.
    const now = await b.locator('[data-active="yes"]').getAttribute("aria-label");
    await b.getByRole("button", { name: "Next promotion" }).click();
    await expect(b.locator('[data-active="yes"]')).not.toHaveAttribute("aria-label", now!);
    await b.getByRole("button", { name: "Previous promotion" }).click();
    await expect(b.locator('[data-active="yes"]')).toHaveAttribute("aria-label", now!);
    // Pause stays paused even after the pointer and focus leave.
    await b.getByRole("button", { name: "Pause promotions" }).click();
    await expect(b.getByRole("button", { name: "Play promotions" })).toHaveAttribute("aria-pressed", "true");
    await v.page.locator("footer").first().click({ position: { x: 5, y: 5 } }).catch(() => {});
    await v.page.mouse.move(5, 700);
    await expect(b).toHaveAttribute("data-running", "no");
    const held = await b.locator('[data-active="yes"]').getAttribute("aria-label");
    await v.page.waitForTimeout(8_000);
    await expect(b.locator('[data-active="yes"]')).toHaveAttribute("aria-label", held!);
    await b.getByRole("button", { name: "Play promotions" }).click();
    await expect(b.getByRole("button", { name: "Pause promotions" })).toHaveAttribute("aria-pressed", "false");
    await v.close();

    const r = await visitor(browser, { reducedMotion: "reduce" });
    await r.page.goto("/");
    await expect(banner(r.page)).toHaveAttribute("data-running", "no");
    await r.close();
  });

  test("edit: lead to the promotion details page; reorder; changes are audited", async ({ browser }) => {
    const c = await as(browser, "content@firstflight.test");
    await c.page.goto(`/staff/ads/${adId}`);
    const ed = c.page.getByRole("region", { name: "Edit" });
    await ed.getByLabel("Its own promotion details page").check();
    await ed.getByLabel("Button (optional)").selectOption("View Promotion");
    await ed.getByRole("button", { name: "Save changes" }).click();
    await ok(c.page, /Saved\. The ad is active/);
    await c.page.goto("/staff/ads");
    const rows = c.page.getByTestId("ad-row");
    const before = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-title")));
    const k = before.indexOf(title);
    expect(k).toBeGreaterThanOrEqual(0);
    await rows.nth(k).getByRole("button", { name: k > 0 ? "↑" : "↓" }).click();
    await ok(c.page, "Display order updated");
    await c.page.reload();
    const after = await c.page.getByTestId("ad-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-title")));
    expect(after.indexOf(title)).toBe(k > 0 ? k - 1 : k + 1);
    await c.close();

    const v = await visitor(browser);
    await v.page.goto("/");
    const slide = await showAd(v.page, title);
    await slide.getByTestId("promo-link").click();
    await v.page.waitForURL(new RegExp(`/promotions/${adId}$`));
    await expect(v.page.getByTestId("promotion-details").getByRole("heading", { name: title })).toBeVisible();
    await v.close();

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/activity?q=" + encodeURIComponent(title));
    for (const t of [/created promotional ad/, /activated promotional ad/, /updated promotional ad/, /moved promotional ad .* the display order/]) await expect(a.page.getByText(t).first()).toBeVisible();
    await a.close();
  });

  test("an expired ad disappears by itself, can't be re-activated without new dates, and can be deleted", async ({ browser }) => {
    await sql("update promotions set starts_at = now() - interval '10 days', expires_at = now() - interval '1 minute' where id = $1", [adId]);
    const v = await visitor(browser);
    await v.page.goto("/");
    await expect(banner(v.page).getByText(title)).toHaveCount(0);
    expect((await v.page.request.get(`/promotions/${adId}`)).status()).toBe(404);
    await v.close();

    const c = await as(browser, "content@firstflight.test");
    await c.page.goto(`/staff/ads/${adId}`);
    await expect(c.page.getByTestId("ad-state")).toHaveText("Expired");
    await c.page.getByRole("button", { name: "Deactivate" }).click();
    await ok(c.page, "Deactivated");
    await c.page.reload();
    await c.page.getByRole("button", { name: "Activate" }).click();
    await alert(c.page, "already expired");
    const del = c.page.getByRole("region", { name: "Delete" });
    await del.getByLabel("Type the title to confirm").fill("wrong");
    await del.getByRole("button", { name: "Delete ad" }).click();
    await alert(c.page, "Type the ad's title exactly");
    await del.getByLabel("Type the title to confirm").fill(title);
    await del.getByRole("button", { name: "Delete ad" }).click();
    await c.page.waitForURL(/\/staff\/ads\?deleted=1/);
    expect(await sql("select id from promotions where id = $1", [adId])).toHaveLength(0);
    await c.close();
  });
});

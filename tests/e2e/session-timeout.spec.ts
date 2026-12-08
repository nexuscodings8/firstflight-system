import { expect, test, type Page } from "@playwright/test";
import { sql } from "./db";

// Sessions end after 10 minutes without activity (warning one minute before) and when the browser is closed.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const who = { email: `idle-${stamp}@example.test`, password: "Idle-Test-2026" };
const MIN = 60_000;
const sessionsOf = async (email: string) => Number((await sql<{ n: number }>("select count(*) n from sessions s join users u on u.id = s.user_id where u.email = $1", [email]))[0].n);

async function signIn(page: Page, email: string, password: string, path = "/login") {
  await page.goto(path);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL((u) => !/\/login$/.test(u.pathname));
}

test.describe.serial("session timeout", () => {
  test("setup: a client account", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Idle Tester");
    await page.getByLabel("Email").fill(who.email);
    await page.getByLabel("Phone").fill(`+25070${String(stamp).slice(-7)}`);
    await page.getByLabel("Create Password").fill(who.password);
    await page.getByLabel("Confirm Password").fill(who.password);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/portal/);
  });

  test("the sign-in cookie ends with the browser (no expiry date)", async ({ page, context }) => {
    await signIn(page, who.email, who.password);
    const c = (await context.cookies()).find((x) => x.name === "ff_session")!;
    expect(c.httpOnly).toBe(true);
    expect(c.expires).toBe(-1); // a session cookie: deleted when the browser closes
    // A new browser (no cookie) must sign in again.
    const fresh = await (await page.context().browser()!.newContext()).newPage();
    await fresh.goto("/portal");
    await expect(fresh).toHaveURL(/\/login/);
    await fresh.context().close();
  });

  test("a warning comes one minute before; staying signed in restarts the 10 minutes", async ({ page }) => {
    await page.clock.install();
    await signIn(page, who.email, who.password);
    await page.goto("/portal");
    await expect(page.getByTestId("idle-warning")).toHaveCount(0);
    await page.clock.fastForward(9 * MIN + 5_000);
    const warn = page.getByRole("alertdialog", { name: "Are you still there?" });
    await expect(warn).toBeVisible();
    await expect(warn).toContainText(/signed out in \d+ seconds?/);
    await warn.getByRole("button", { name: "Stay signed in" }).click();
    await expect(warn).toHaveCount(0);
    await page.clock.fastForward(8 * MIN);
    await expect(warn).toHaveCount(0); // the 10 minutes started again
    await expect(page).toHaveURL(/\/portal$/);
  });

  test("after 10 minutes without activity the person is signed out and comes back to the same page after signing in", async ({ page }) => {
    await page.clock.install();
    await signIn(page, who.email, who.password);
    await page.goto("/portal/payments");
    const before = await sessionsOf(who.email);
    await page.clock.fastForward(10 * MIN + 2_000);
    await page.waitForURL(/\/login\?reason=idle/);
    await expect(page.getByTestId("idle-notice")).toContainText("signed out after 10 minutes without activity");
    expect(await sessionsOf(who.email)).toBe(before - 1); // the session was ended on the server too
    await page.goto("/portal");
    await expect(page).toHaveURL(/\/login/);
    await page.goto(`/login?reason=idle&next=${encodeURIComponent("/portal/payments")}`);
    await page.getByLabel("Email").fill(who.email);
    await page.getByLabel("Password", { exact: true }).fill(who.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/portal\/payments$/);
  });

  test("activity is reported to the server, so it keeps the session alive", async ({ page }) => {
    await page.clock.install();
    await signIn(page, who.email, who.password);
    await page.goto("/portal");
    await sql("update sessions s join users u on u.id = s.user_id set s.last_seen_at = now(3) - interval 5 minute where u.email = $1", [who.email]);
    await page.clock.fastForward(2 * MIN); // past the once-a-minute report
    await page.mouse.click(5, 300);
    await expect.poll(async () => Number((await sql<{ s: number }>("select min(timestampdiff(second, s.last_seen_at, now(3))) s from sessions s join users u on u.id = s.user_id where u.email = $1", [who.email]))[0].s), { timeout: 10_000 }).toBeLessThan(30);
  });

  test("the server ends a session left inactive for 10 minutes, even with the page closed (staff too)", async ({ page }) => {
    await signIn(page, "finance@firstflight.test", PW, "/staff/login");
    await sql("update sessions s join users u on u.id = s.user_id set s.last_seen_at = now(3) - interval 11 minute where u.email = 'finance@firstflight.test'");
    // The open page may already be heading to the sign-in page itself; either way that is where it ends up.
    await page.goto("/staff/finance").catch(() => undefined);
    await expect(page).toHaveURL(/\/staff\/login/);
    const r = await page.request.post("/api/session");
    expect(r.status()).toBe(401);
  });
});

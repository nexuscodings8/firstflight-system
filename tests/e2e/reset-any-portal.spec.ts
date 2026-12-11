import { expect, test, type Page } from "@playwright/test";
import { sql } from "./db";

// "Forgot password" sends the reset link to the account's own address whichever portal's page was used: a staff
// member on the client page (or a client on the staff page) used to get nothing at all.
async function ask(page: Page, path: string, typed: string) {
  await page.goto(path);
  await page.getByLabel("Email").fill(typed);
  await page.getByRole("button").filter({ hasText: /send|reset/i }).first().click();
  await expect(page.getByText(/If an account exists/)).toBeVisible();
}
const lastTo = async (since: Date) => (await sql<{ to_email: string }>("select to_email from email_log where subject = 'Reset your FIRST FLIGHT password' and created_at >= $1 order by created_at desc limit 1", [since]))[0]?.to_email;

test.describe.serial("password reset from either portal page", () => {
  test.beforeEach(async () => { await sql("delete from rate_limits"); });

  test("staff member on the client page, client on the staff page, any letter case: all reach their own address", async ({ page }) => {
    for (const [path, typed, account] of [
      ["/forgot-password", "finance@firstflight.test", "finance@firstflight.test"],
      ["/staff/forgot-password", "client@firstflight.test", "client@firstflight.test"],
      ["/forgot-password", "  Client@FirstFlight.TEST ", "client@firstflight.test"],
      ["/staff/forgot-password", "finance@firstflight.test", "finance@firstflight.test"],
    ] as const) {
      const since = new Date(Date.now() - 1000);
      await ask(page, path, typed);
      await expect.poll(() => lastTo(since)).toBe(account);
    }
    const [a] = await sql<{ summary: string }>("select summary from activities where action = 'user.password_reset_requested' and summary like '%(from the client portal page)%' order by created_at desc limit 1");
    expect(a.summary).toMatch(/Olivier Kayitare \(from the client portal page\): email (sent|not sent)/);
  });

  test("an unknown email still gets the same answer and nothing is sent", async ({ page }) => {
    const nobody = `nobody-${Date.now()}@example.test`;
    await ask(page, "/forgot-password", nobody);
    await page.waitForTimeout(500);
    expect(await sql("select id from email_log where to_email = $1", [nobody])).toHaveLength(0);
  });
});

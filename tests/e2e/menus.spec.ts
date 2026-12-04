import { expect, test } from "@playwright/test";
import { loginPath, notLogin } from "./portal";

// Menus are grouped by purpose; each role keeps exactly its own items (grouping never adds or removes access).
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const MENUS: Record<string, { groups: string[]; has: string[]; not: string[] }> = {
  "admin@firstflight.test": { groups: ["Clients and applications", "Payments and invoices", "Processing", "Finance and accounting", "Email", "Staff", "Website", "System", "Communication", "Account"], has: ["Applications", "Staff and roles", "Launch checks", "Official email"], not: [] },
  "finance@firstflight.test": { groups: ["Payments", "Invoices and balances", "Refunds and amendments", "Commissions and accounting", "Clients", "Fees and rules"], has: ["Payments to verify", "Accounting", "Client emails"], not: ["Staff and roles", "Official email", "Register a client", "Launch checks"] },
  "consultant@firstflight.test": { groups: ["Clients and applications", "Contracts and final collection", "Payments and commissions", "Communication"], has: ["My applications", "Record client payment", "My commissions"], not: ["Accounting", "Staff and roles", "Payments to verify", "Client emails"] },
  "content@firstflight.test": { groups: ["Destinations and services", "Website"], has: ["Countries", "Promotional ads"], not: ["Applications", "Accounting", "Staff and roles"] },
  "client@firstflight.test": { groups: ["My applications", "Payments and requests", "Help and messages", "Account"], has: ["Document center", "Contact support"], not: ["Accounting", "Applications"] },
};

for (const [email, m] of Object.entries(MENUS)) {
  test(`grouped menu for ${email.split("@")[0]}`, async ({ page }) => {
    // password.spec changes the content manager's password; whichever one is current works.
    for (const pw of [PW, "NewPass-2026-ok"]) {
      await page.goto(loginPath(email));
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password", { exact: true }).fill(pw);
      await page.getByRole("button", { name: "Sign in" }).click();
      if (await page.waitForURL(notLogin, { timeout: 8000 }).then(() => true, () => false)) break;
    }
    const nav = page.getByRole("navigation", { name: "Sections" });
    for (const g of m.groups) await expect(nav.getByText(g, { exact: true }).first()).toBeVisible();
    for (const l of m.has) await expect(nav.getByRole("link", { name: new RegExp(`^${l}`) })).toHaveCount(1);
    for (const l of m.not) await expect(nav.getByRole("link", { name: new RegExp(`^${l}(\\d+ waiting)?$`) })).toHaveCount(0);
    // Each link appears once; the active page is marked.
    const hrefs = await nav.getByRole("link").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    expect(new Set(hrefs).size).toBe(hrefs.length);
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  });
}

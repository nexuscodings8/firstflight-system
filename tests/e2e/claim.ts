import { expect, type Page } from "@playwright/test";
import { sql } from "./db";

// A registered client starts in Available clients; the consultant who will serve them takes them there.
export async function claimFromAvailable(page: Page, clientEmail: string) {
  const [a] = await sql<{ id: string; reference: string }>("select a.id, a.reference from applications a join users u on u.id = a.client_id where u.email = $1 order by a.created_at desc limit 1", [clientEmail]);
  await page.goto("/staff/available");
  await page.locator(`form:has(input[name="applicationId"][value="${a.id}"])`).getByRole("button", { name: "Assign to myself" }).click();
  await expect(page.getByRole("status").filter({ hasText: `${a.reference} is now assigned to you` }).first()).toBeVisible();
  return a;
}

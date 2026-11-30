import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";

// Employee ID cards and the accounting module.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const PNG = path.join(__dirname, "photo.png");
const today = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);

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
const ok = (p: Page, t: string | RegExp) => expect(p.getByRole("status").filter({ hasText: t }).first()).toBeVisible();
const alert = (p: Page, t: string | RegExp) => expect(p.getByRole("alert").filter({ hasText: t }).first()).toBeVisible();

test.describe.serial("employee ID cards and accounting", () => {
  test.describe.configure({ timeout: 120_000 });

  test("every staff account has its own card with its employee number; admins edit, reissue and print; staff print only their own", async ({ browser }) => {
    const staff = await sql<{ id: string; employee_number: string }>("select u.id, u.employee_number from users u join employee_cards c on c.user_id = u.id where u.role <> 'CLIENT'");
    const all = await sql<{ n: number }>("select count(*)::int as n from users where role <> 'CLIENT'");
    expect(staff.length).toBe(all[0].n); // existing and new staff all have a card

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/cards");
    await expect(a.page.getByTestId("card-admin")).toHaveCount(staff.length);
    const k = (await sql<{ id: string; employee_number: string }>("select id, employee_number from users where email = 'consultant@firstflight.test'"))[0];
    const card = a.page.getByTestId("card-admin").filter({ has: a.page.locator(`[data-employee="${k.employee_number}"]`) }).first();
    await expect(card.getByTestId("card-number")).toHaveText(k.employee_number);
    await expect(card.getByTestId("card-name")).toHaveText("Sandrine Umutoni");
    await expect(card.getByTestId("card-status")).toHaveText("Active");
    await card.getByLabel("Job title").fill("Senior Study Consultant");
    await card.getByLabel("Department").fill("Study Abroad");
    await card.getByLabel("Photo (JPG or PNG)").setInputFiles(PNG);
    await card.getByRole("button", { name: "Save card details" }).click();
    await ok(a.page, "Card details saved for Sandrine Umutoni");
    await a.page.reload();
    await expect(card.getByTestId("employee-card")).toContainText("Senior Study Consultant");
    await expect(card.getByRole("img", { name: "Photo of Sandrine Umutoni" })).toBeVisible();
    await card.getByRole("button", { name: "Reissue card" }).click();
    await ok(a.page, "Card reissued (version 2)");
    // Search by employee number; print several at once.
    await a.page.goto(`/staff/cards?q=${k.employee_number}`);
    await expect(a.page.getByTestId("card-admin")).toHaveCount(1);
    await a.page.goto("/staff/cards");
    for (const n of staff.slice(0, 2)) await a.page.locator(`input[name="ids"][value="${n.id}"]`).check();
    await a.page.getByRole("button", { name: "Print selected cards" }).click();
    await a.page.waitForURL(/\/staff\/cards\/print/);
    await expect(a.page.getByTestId("employee-card")).toHaveCount(2);
    const box = await a.page.getByTestId("employee-card").first().locator("> div").first().boundingBox();
    expect(Math.round(box!.width)).toBe(Math.round((85.6 / 25.4) * 96)); // 85.6 mm wide
    await a.page.goto("/staff/activity?q=" + encodeURIComponent("employee card"));
    await expect(a.page.getByText(/updated the employee card details of Sandrine Umutoni/).first()).toBeVisible();
    await a.close();

    // A consultant sees and prints their own card only, and can't manage cards.
    const c = await as(browser, "consultant@firstflight.test");
    await c.page.goto("/staff/profile");
    await expect(c.page.getByTestId("card-number")).toHaveText(k.employee_number);
    await c.page.goto(`/staff/cards/print?ids=${staff.map((x) => x.id).join(",")}`);
    await expect(c.page.getByTestId("employee-card")).toHaveCount(1);
    await expect(c.page.getByTestId("card-number")).toHaveText(k.employee_number);
    await c.page.goto("/staff/cards");
    await expect(c.page).toHaveURL(/\/forbidden/);
    await c.page.goto("/staff/accounting");
    await expect(c.page).toHaveURL(/\/forbidden/);
    expect((await c.page.request.get("/staff/accounting/export?type=trial&format=pdf")).status()).toBe(404);
    await c.close();
  });

  test("an expense posts a balanced entry; the books can't be edited, duplicated or unbalanced", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/accounting/expenses");
    await f.page.getByLabel("Category").selectOption({ label: "5200 Rent" });
    await f.page.getByLabel("Paid from").selectOption({ label: "1010 Bank account" });
    await f.page.getByLabel("Amount", { exact: true }).fill("250000");
    await f.page.getByLabel("Description").fill(`Office rent ${stamp}`);
    await f.page.getByRole("button", { name: "Record and post the expense" }).click();
    await ok(f.page, /Expense EX-\d{4}-\d{4} recorded and posted \(JE-\d{4}-\d{4}\)/);
    await f.page.goto(`/staff/accounting/journal?currency=RWF&q=${encodeURIComponent(`Office rent ${stamp}`)}`);
    const je = f.page.getByTestId("journal-entry");
    await expect(je).toHaveCount(1);
    await expect(je.getByTestId("journal-line").first()).toContainText("5200 Rent");
    await expect(je.getByTestId("journal-line").first()).toContainText("250,000.00 RWF");
    await expect(je.getByTestId("journal-line").last()).toContainText("1010 Bank account");
    const number = (await je.getAttribute("data-number"))!;

    // Posting "missing" entries again doesn't duplicate anything.
    await f.page.goto("/staff/accounting");
    await expect(f.page.getByTestId("check-unposted")).toContainText("Every verified transaction is in the books");
    await expect(f.page.getByTestId("check-trial")).toContainText("Trial balance agrees");
    const dupes = await sql("select source_type, source_id from journal_entries group by 1, 2 having count(*) > 1");
    expect(dupes).toHaveLength(0);
    const unbalanced = await sql("select entry_id from journal_lines group by entry_id having sum(debit) <> sum(credit)");
    expect(unbalanced).toHaveLength(0);
    // The database itself protects posted records and double entry.
    await expect(sql("update journal_lines set debit = debit + 1 where entry_id = (select id from journal_entries where number = $1)", [number])).rejects.toThrow(/cannot be changed/);
    await expect(sql("delete from journal_entries where number = $1", [number])).rejects.toThrow(/cannot be changed or deleted/);
    await expect(sql(`with e as (insert into journal_entries (id, number, entry_date, description, currency, source_type, source_id, process) values (gen_random_uuid()::text, 'JE-TEST-${stamp}', now(), 'x', 'RWF', 'TEST', '${stamp}', 'test') returning id)
      insert into journal_lines (id, entry_id, account_id, debit, credit) select gen_random_uuid()::text, e.id, (select id from ledger_accounts where code = '1000'), 10, 0 from e`)).rejects.toThrow(/not balanced/);

    // Ledger: running and closing balance for the rent account.
    await f.page.goto(`/staff/accounting/ledger?currency=RWF&account=${(await sql<{ id: string }>("select id from ledger_accounts where code = '5200'"))[0].id}`);
    await expect(f.page.getByTestId("report")).toContainText(number);
    await expect(f.page.getByTestId("report").locator('tr[data-kind="grand"]')).toContainText("250,000.00 RWF");
    await f.close();
  });

  test("adjustments need a second person's approval; a reversal undoes an entry without deleting it", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/accounting/adjustments");
    const form = f.page.getByRole("region", { name: "Propose an adjustment" });
    await form.getByLabel("Description").fill(`Petty cash correction ${stamp}`);
    await form.getByLabel("Reason").fill("Receipt found for an unrecorded taxi fare");
    await form.getByLabel("Line 1 account").selectOption({ label: "5700 Travel and transport" });
    await form.getByLabel("Line 1 debit").fill("5000");
    await form.getByLabel("Line 2 account").selectOption({ label: "1000 Cash on hand" });
    await form.getByLabel("Line 2 credit").fill("4000");
    await form.getByRole("button", { name: "Propose adjustment" }).click();
    await alert(f.page, "must be equal");
    await form.getByLabel("Line 2 credit").fill("5000");
    await form.getByRole("button", { name: "Propose adjustment" }).click();
    await ok(f.page, /Adjustment ADJ-\d{4}-\d{4} proposed/);
    await f.page.reload();
    const adj = f.page.getByTestId("adjustment").filter({ hasText: `Petty cash correction ${stamp}` });
    await expect(adj).toHaveAttribute("data-status", "PENDING");
    await expect(adj.getByText("You proposed this: someone else must approve or reject it.")).toBeVisible();
    await expect(adj.getByRole("button", { name: "Approve and post" })).toHaveCount(0);

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/accounting/adjustments");
    const aadj = a.page.getByTestId("adjustment").filter({ hasText: `Petty cash correction ${stamp}` });
    await aadj.getByRole("button", { name: "Approve and post" }).click();
    await ok(a.page, /approved and posted as JE-\d{4}-\d{4}/);

    // Admin proposes reversing the rent expense; Finance approves.
    await a.page.goto(`/staff/accounting/journal?currency=RWF&q=${encodeURIComponent(`Office rent ${stamp}`)}`);
    const rent = a.page.getByTestId("journal-entry").last();
    const rentNo = (await rent.getAttribute("data-number"))!;
    await rent.getByText(`Propose a reversal of ${rentNo}`).click();
    await rent.getByLabel("Reason").fill("Rent was paid by the landlord's agent, recorded twice");
    await rent.getByRole("button", { name: "Propose reversal" }).click();
    await ok(a.page, new RegExp(`Reversal ADJ-\\d{4}-\\d{4} proposed for ${rentNo}`));
    await f.page.reload();
    const rev = f.page.getByTestId("adjustment").filter({ hasText: `Reversal of ${rentNo}` });
    await rev.getByRole("button", { name: "Approve and post" }).click();
    await ok(f.page, /approved and posted/);
    await f.page.goto(`/staff/accounting/journal?currency=RWF&from=2020-01-01&q=${rentNo}`);
    await expect(f.page.locator(`[data-number="${rentNo}"]`)).toContainText("Reversed"); // the original stays, marked
    await expect(f.page.getByTestId("journal-entry").filter({ hasText: "Reversal" }).first()).toBeVisible();

    // Reconciliation with a difference becomes a proposal.
    await f.page.goto("/staff/accounting/adjustments");
    const rec = f.page.getByRole("region", { name: "Reconciliations" });
    await rec.getByLabel("Account", { exact: true }).selectOption({ label: "1020 Mobile money" });
    await rec.getByLabel("Balance on the statement").fill("-1500");
    await rec.getByLabel(/Propose an adjustment for any difference/).check();
    await rec.getByLabel("Note").fill(`MoMo charges not recorded ${stamp}`);
    await rec.getByRole("button", { name: "Record reconciliation" }).click();
    await ok(f.page, /Difference of .* recorded; adjustment ADJ-\d{4}-\d{4} proposed/);

    // Trial balance and balance sheet still agree; the audit report shows who proposed and approved.
    await f.page.goto(`/staff/accounting/reports?type=trial&currency=RWF&to=${today()}`);
    await expect(f.page.getByTestId("report-note")).toHaveText("Balanced: total debits equal total credits.");
    await f.page.goto(`/staff/accounting/reports?type=balance&currency=RWF&to=${today()}`);
    await expect(f.page.getByTestId("report-note")).toHaveText("Balanced: assets equal liabilities plus equity.");
    await f.page.goto(`/staff/accounting/reports?type=audit&from=2020-01-01&to=${today()}`);
    await expect(f.page.getByTestId("report")).toContainText(/Proposed by Olivier Kayitare; approved by .* on/);
    await a.close(); await f.close();
  });

  test("financial statements follow the transactions and export as PDF and Excel", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    for (const [type, text] of [["income", "Total expenses"], ["balance", "Total assets"], ["cashflow", "Closing cash"], ["trial", "Total"], ["summary", "Client payments received"]] as const) {
      await f.page.goto(`/staff/accounting/reports?type=${type}&currency=RWF&from=2020-01-01&to=${today()}`);
      await expect(f.page.getByTestId("report")).toContainText(text);
    }
    await f.page.goto(`/staff/accounting/reports?type=income&currency=RWF&from=2020-01-01&to=${today()}`);
    // The petty cash correction (5,000) stays; the reversed rent nets to zero.
    await expect(f.page.getByTestId("report").locator("tr", { hasText: "5700 Travel and transport" })).toContainText("5,000.00 RWF");
    await expect(f.page.getByTestId("report").locator("tr", { hasText: "5200 Rent" })).toHaveCount(0);
    const pdf = await f.page.request.get(`/staff/accounting/export?type=income&currency=RWF&from=2020-01-01&to=${today()}&format=pdf`);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect((await pdf.body()).subarray(0, 4).toString()).toBe("%PDF");
    const xlsx = await f.page.request.get(`/staff/accounting/export?type=journal&currency=RWF&from=2020-01-01&to=${today()}&format=xlsx`);
    expect(xlsx.headers()["content-type"]).toContain("spreadsheetml");
    expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
    await f.close();
  });
});

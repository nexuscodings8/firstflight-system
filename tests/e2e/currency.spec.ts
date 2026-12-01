import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";

// Multi-currency payments with RWF accounting: rates with history, the preview before confirming, the payment's
// permanent snapshot, RWF journals that trace back to the original amount, and the client's RWF summary.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const who = { name: "Pacifique Mugabo", email: `pacifique-${stamp}@example.test`, phone: `+25073${String(stamp).slice(-7)}`, password: "Paci-Pass-2026!" };
const PDF = path.join(__dirname, "sample.pdf");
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
async function setRate(p: Page, currency: string, rate: string, note = "") {
  await p.goto("/staff/accounting/rates");
  await p.getByLabel("Currency", { exact: true }).selectOption(currency);
  await p.getByLabel("RWF for 1 unit").fill(rate);
  if (note) await p.getByLabel("Note or source (optional)").fill(note);
  await p.getByRole("button", { name: "Save the rate" }).click();
  await ok(p, new RegExp(`1 ${currency} = .* RWF saved`));
}

test.describe.serial("multi-currency payments and RWF accounting", () => {
  test.describe.configure({ timeout: 150_000 });
  let portalPath = "", staffPath = "";

  test("set-up: a client with a USD invoice (900 USD study fee, first instalment 450 USD)", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/clients/new");
    await a.page.getByLabel("Full name").fill(who.name);
    await a.page.getByLabel("Email", { exact: true }).fill(who.email);
    await a.page.getByLabel("Phone (with country code)").fill(who.phone);
    await a.page.getByLabel("Open an application for (optional)").selectOption({ label: "MSc Data Science, University of Manitoba" });
    await a.page.getByRole("button", { name: "Create client account" }).click();
    const activation = (await a.page.getByTestId("activation-link").textContent())!.trim();
    await a.close();
    const ctx = await browser.newContext();
    const c = await ctx.newPage();
    await c.goto(new URL(activation).pathname + new URL(activation).search);
    await c.getByLabel("Create Password", { exact: true }).fill(who.password);
    await c.getByLabel("Confirm Password", { exact: true }).fill(who.password);
    await c.getByRole("button", { name: "Activate and sign in" }).click();
    await c.waitForURL(/\/portal/);
    await ctx.close();

    const k = await as(browser, "consultant2@firstflight.test");
    await k.page.goto("/staff/available");
    await k.page.getByTestId("available-client").filter({ hasText: who.name }).getByRole("button", { name: "Assign to myself" }).click();
    await ok(k.page, /is now assigned to you/);
    const [row] = await sql<{ id: string }>("select a.id from applications a join users u on u.id = a.client_id where u.email = $1", [who.email]);
    await k.page.goto(`/staff/applications/${row.id}`);
    await k.page.waitForURL(/\/staff\/applications\/[^/]+$/);
    staffPath = new URL(k.page.url()).pathname;
    portalPath = staffPath.replace("/staff/", "/portal/");
    await k.page.getByLabel("Stage", { exact: true }).selectOption("INITIAL_PAYMENT");
    await k.page.getByRole("button", { name: "Save progress" }).click();
    await ok(k.page, "moved to Initial invoice and payment");
    await k.close();

    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto(staffPath);
    await f.page.getByRole("button", { name: "Confirm schedule and issue the first invoice" }).click();
    await ok(f.page, /Invoiced now: INV-/);
    await f.close();
  });

  test("Finance manages rates: a new rate is a new row with who and when; rates can't be edited or deleted; consultants can't manage them", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    await setRate(f.page, "USD", "1500", `test ${stamp}`);
    const usd = f.page.getByTestId("currency-row").filter({ hasText: "USD" });
    await expect(usd.getByTestId("current-rate")).toHaveText("1 USD = 1,500 RWF");
    const hist = f.page.getByTestId("rate-history-row").and(f.page.locator('[data-code="USD"]'));
    await expect(hist.filter({ hasText: "1 USD = 1,450 RWF" })).toHaveCount(1); // the earlier rate stays in the history
    await expect(hist.filter({ hasText: "1 USD = 1,500 RWF" }).filter({ hasText: "Olivier Kayitare" })).toBeVisible();
    await expect(f.page.getByTestId("rate-policy")).toContainText("Rates are never edited or deleted");

    // A rate can't be set to take effect before the current one (history isn't rewritten), nor be zero.
    await f.page.getByLabel("Currency", { exact: true }).selectOption("USD");
    await f.page.getByLabel("RWF for 1 unit").fill("1400");
    await f.page.getByLabel("Effective from (Kigali time)").fill("2024-01-01T09:00");
    await f.page.getByRole("button", { name: "Save the rate" }).click();
    await alert(f.page, "A new rate must take effect after it");
    await f.page.getByLabel("RWF for 1 unit").fill("0");
    await f.page.getByRole("button", { name: "Save the rate" }).click();
    await alert(f.page, "Enter the rate");

    // The database refuses any change to a rate.
    const [r] = await sql<{ id: string }>("select id from exchange_rates where currency = 'USD' and rate = 1500");
    await expect(sql("update exchange_rates set rate = 1 where id = $1", [r.id])).rejects.toThrow(/kept as history/);
    await expect(sql("delete from exchange_rates where id = $1", [r.id])).rejects.toThrow(/kept as history/);
    const [log] = await sql<{ n: number }>("select count(*)::int n from activities where action = 'fx.rate_set' and summary like '%1 USD = 1,500 RWF%'");
    expect(log.n).toBe(1);

    // A currency without a rate can't be used for payments.
    await f.page.getByLabel("Code").fill("KES");
    await f.page.getByLabel("Name", { exact: true }).fill("Kenyan shilling");
    await f.page.getByRole("button", { name: "Add the currency" }).click();
    await ok(f.page, "KES added");
    await expect(f.page.getByTestId("currency-row").filter({ hasText: "KES" }).getByTestId("current-rate")).toHaveText("No rate yet");
    await f.close();

    const k = await as(browser, "consultant2@firstflight.test");
    const res = await k.page.goto("/staff/accounting/rates");
    expect(k.page.url().includes("/staff/accounting/rates") && res?.status() === 200 && (await k.page.getByRole("heading", { name: "Exchange rates" }).count()) > 0).toBe(false);
    await k.close();
  });

  test("client pays in EUR: sees the amount, rate, RWF and invoice equivalent before confirming; a changed rate is caught; the original is kept", async ({ browser }) => {
    const c = await as(browser, who.email, who.password);
    await c.page.goto(portalPath);
    const inv = c.page.locator("li", { hasText: "Instalment 1 of 2" }).first();
    await inv.getByText(/I've paid INV-/).click();
    const cur = inv.getByLabel("Currency", { exact: true });
    await expect(cur.locator("option")).toContainText(["RWF", "CAD", "EUR", "GBP", "USD"]);
    await expect(cur.locator("option", { hasText: "KES" })).toHaveCount(0); // no rate, not offered
    await inv.getByLabel("Amount paid").fill("200");
    await cur.selectOption("EUR");
    const pv = inv.getByTestId("fx-preview");
    await expect(pv.getByTestId("fx-entered")).toHaveText("200.00 EUR");
    await expect(pv.getByTestId("fx-rate")).toHaveText("1 EUR = 1,550 RWF");
    await expect(pv.getByTestId("fx-rwf")).toHaveText("310,000.00 RWF");
    await expect(pv.getByTestId("fx-invoice")).toContainText("206.67 USD"); // 310,000 / 1,500
    await expect(pv).toContainText("Rate in effect since");

    // The rate changes while the form is open: the server refuses the stale rate.
    const f = await as(browser, "finance@firstflight.test");
    await setRate(f.page, "EUR", "1560");
    await inv.getByLabel("Transaction reference").fill(`EUR-${stamp}`);
    await inv.getByLabel("Date paid").fill(today());
    await inv.getByLabel(/Proof of payment/).setInputFiles(PDF);
    await inv.getByRole("button", { name: /Confirm and submit payment for INV-/ }).click();
    await alert(c.page, /exchange rate has just changed/i);

    // Reload: the new rate is shown and locked with the submission.
    await c.page.reload();
    const inv2 = c.page.locator("li", { hasText: "Instalment 1 of 2" }).first();
    await inv2.getByText(/I've paid INV-/).click();
    await inv2.getByLabel("Currency", { exact: true }).selectOption("EUR");
    await inv2.getByLabel("Amount paid").fill("200");
    await expect(inv2.getByTestId("fx-rate")).toHaveText("1 EUR = 1,560 RWF");
    await expect(inv2.getByTestId("fx-rwf")).toHaveText("312,000.00 RWF");
    await inv2.getByLabel("Transaction reference").fill(`EUR-${stamp}`);
    await inv2.getByLabel("Date paid").fill(today());
    await inv2.getByLabel(/Proof of payment/).setInputFiles(PDF);
    await inv2.getByRole("button", { name: /Confirm and submit payment for INV-/ }).click();
    await ok(c.page, /Finance/);
    await c.page.reload();
    await expect(c.page.getByText(/Waiting for Finance: 200\.00 EUR \(counts as \$208/)).toBeVisible();
    await expect(c.page.getByText(/1 EUR = 1,560 RWF = 312,000\.00 RWF \(rate locked\)/)).toBeVisible();

    // A later rate doesn't change the locked one: Finance approves at 1,560.
    await setRate(f.page, "EUR", "1600");
    await f.page.goto("/staff/finance/verify");
    const card = f.page.locator("article", { hasText: `EUR-${stamp}` });
    await expect(card).toContainText("200.00 EUR");
    await expect(card.getByTestId("verify-fx")).toContainText("Locked rate 1 EUR = 1,560 RWF = 312,000.00 RWF");
    await card.getByRole("button", { name: "Approve payment" }).click();
    await expect(card).toHaveCount(0);

    const [p] = await sql<Record<string, string>>("select p.id, p.amount, p.original_amount, p.original_currency, p.exchange_rate, p.rwf_amount, p.receipt_number from payments p where p.reference = $1", [`EUR-${stamp}`]);
    expect([p.original_amount, p.original_currency, Number(p.exchange_rate), p.rwf_amount, p.amount]).toEqual(["200.00", "EUR", 1560, "312000.00", "208.00"]); // 312,000 / 1,500 USD
    // The snapshot is permanent: the database refuses to change it.
    await expect(sql("update payments set exchange_rate = 1600 where id = $1", [p.id])).rejects.toThrow(/keeps its original amount/);
    await expect(sql("update payments set rwf_amount = 1 where id = $1", [p.id])).rejects.toThrow(/keeps its original amount/);

    // The receipt shows the original amount, the rate and the RWF value.
    await c.page.reload();
    await c.page.getByRole("link", { name: /^Receipt RC-/ }).first().click();
    await expect(c.page.getByText("€200", { exact: false }).first()).toBeVisible();
    await expect(c.page.getByTestId("receipt-fx")).toContainText("1 EUR = 1,560 RWF · RWF equivalent 312,000.00 RWF · counted as $208");
    await c.close(); await f.close();
  });

  test("Finance records an RWF payment on the same USD invoice; the RWF summary adds historical RWF values; consultants see it", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto(staffPath);
    const first = f.page.locator("li", { hasText: "Instalment 1 of 2" }).first();
    await first.getByText(/Record a payment on/).click();
    await first.getByLabel("Amount", { exact: true }).fill("150000");
    await first.getByLabel("Currency", { exact: true }).selectOption("RWF");
    await expect(first.getByTestId("fx-invoice")).toContainText("100.00 USD"); // 150,000 / 1,500
    await first.getByLabel("Payment reference", { exact: true }).fill(`RWF-${stamp}`);
    await first.getByLabel("Date paid").fill(today());
    await first.getByRole("button", { name: "Record payment and issue receipt" }).click();
    await ok(f.page, /150,000\.00 RWF/);
    const [p] = await sql<Record<string, string>>("select amount, original_amount, original_currency, exchange_rate, rwf_amount from payments where reference = $1", [`RWF-${stamp}`]);
    expect([p.original_amount, p.original_currency, Number(p.exchange_rate), p.rwf_amount, p.amount]).toEqual(["150000.00", "RWF", 1, "150000.00", "100.00"]);
    await f.close();

    const c = await as(browser, who.email, who.password);
    await c.page.goto(portalPath);
    const lines = c.page.getByTestId("payment-line");
    await expect(lines.filter({ hasText: "200.00 EUR" })).toContainText("312,000.00 RWF");
    await expect(lines.filter({ hasText: "150,000.00 RWF" })).toBeVisible();
    const sum = c.page.getByTestId("rwf-summary");
    await expect(sum.getByTestId("rwf-paid")).toHaveText("462,000.00 RWF"); // 312,000 + 150,000 (each at its own rate)
    // 900 − 308 = 592 USD left at today's 1,500 → 888,000; total = paid + remaining.
    await expect(sum.getByTestId("rwf-remaining")).toHaveText("888,000.00 RWF");
    await expect(sum.getByTestId("rwf-total")).toHaveText("1,350,000.00 RWF");
    await expect(sum.getByTestId("rwf-paid-count")).toHaveText("0");
    await expect(sum.getByTestId("rwf-open-count")).toHaveText("2");
    await c.close();

    const k = await as(browser, "consultant2@firstflight.test");
    await k.page.goto(staffPath);
    await expect(k.page.getByTestId("rwf-summary").getByTestId("rwf-paid")).toHaveText("462,000.00 RWF");
    await expect(k.page.getByTestId("payment-line").filter({ hasText: "200.00 EUR" })).toContainText("1 EUR = 1,560 RWF");
    await k.close();
  });

  test("the books are in RWF: one entry per payment, traceable to the original amount and rate; no duplicates", async ({ browser }) => {
    const rows = await sql<Record<string, string>>(`select je.number, je.currency, je.original_amount, je.original_currency, je.exchange_rate, (select sum(debit) from journal_lines l where l.entry_id = je.id) dr
      from journal_entries je join payments p on p.id = je.source_id where je.source_type = 'CLIENT_PAYMENT' and p.reference in ($1, $2) order by je.number`, [`EUR-${stamp}`, `RWF-${stamp}`]);
    expect(rows).toHaveLength(2);
    const eur = rows.find((r) => r.original_currency === "EUR")!;
    expect([eur.currency, eur.original_amount, Number(eur.exchange_rate), eur.dr]).toEqual(["RWF", "200.00", 1560, "312000.00"]);
    const rwf = rows.find((r) => r.original_currency !== "EUR")!;
    expect([rwf.currency, rwf.dr]).toEqual(["RWF", "150000.00"]);

    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto(`/staff/accounting/journal?currency=RWF&source=CLIENT_PAYMENT&q=${eur.number}`);
    await expect(f.page.locator(`[data-number="${eur.number}"]`).getByTestId("journal-fx")).toHaveText("Original 200.00 EUR at 1 EUR = 1,560 RWF = 312,000.00 RWF");
    // Posting again never duplicates.
    await f.page.goto("/staff/accounting");
    const [n] = await sql<{ n: number }>("select count(*)::int n from journal_entries where source_type = 'CLIENT_PAYMENT' and source_id in (select id from payments where reference = $1)", [`EUR-${stamp}`]);
    expect(n.n).toBe(1);
    // The multi-currency list and the exports.
    await f.page.goto("/staff/accounting/rates");
    await expect(f.page.getByTestId("fx-row").filter({ hasText: "200.00 EUR" })).toContainText("312,000.00 RWF");
    for (const q of ["type=fx&format=xlsx", "type=fx&format=pdf", "type=rates&format=pdf", "type=rates&format=xlsx"]) {
      const r = await f.page.request.get(`/staff/accounting/export?${q}`);
      expect(r.status()).toBe(200);
    }
    const k = await as(browser, "consultant2@firstflight.test");
    expect((await k.page.request.get("/staff/accounting/export?type=rates&format=pdf")).status()).toBe(404);
    await k.close(); await f.close();
  });

  test("earlier records: a foreign-currency entry is restated in RWF (original kept) and an earlier expense gets the rate of its own date", async ({ browser }) => {
    const [acc] = await sql<{ cash: string; exp: string }>("select (select id from ledger_accounts where code = '1010') cash, (select id from ledger_accounts where code = '5900') exp");
    const [fin] = await sql<{ id: string }>("select id from users where email = 'finance@firstflight.test'");
    // An entry posted in USD before RWF accounting (2025-03-10, rate then 1,450), and an expense without its RWF value.
    const [je] = await sql<{ id: string; number: string }>(`with e as (insert into journal_entries (id, number, entry_date, description, currency, source_type, source_id, process, recorded_by_id)
      values (gen_random_uuid()::text, $1, '2025-03-10T10:00:00+02:00', 'Legacy USD expense', 'USD', 'ADJUSTMENT', $2, 'Legacy', $3) returning id, number),
      l as (insert into journal_lines (id, entry_id, account_id, debit, credit) select gen_random_uuid()::text, e.id, $4, 100, 0 from e union all select gen_random_uuid()::text, e.id, $5, 0, 100 from e)
      select id, number from e`, [`JE-LEGACY-${stamp}`, `legacy-${stamp}`, fin.id, acc.exp, acc.cash]);
    await sql(`insert into expenses (id, reference, spent_on, account_id, paid_from_id, description, amount, currency, recorded_by_id)
      values (gen_random_uuid()::text, $1, '2025-03-11T12:00:00+02:00', $2, $3, 'Legacy GBP expense', 50, 'GBP', $4)`, [`EX-LEGACY-${stamp}`, acc.exp, acc.cash, fin.id]);

    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/accounting/rates");
    await expect(f.page.getByTestId("fx-waiting")).toContainText("earlier record(s)");
    await f.page.getByRole("button", { name: "Apply rates to earlier records" }).click();
    await ok(f.page, /posted in RWF/);

    const out = await sql<Record<string, string>>(`select source_type, currency, original_amount, original_currency, exchange_rate, reverses_id, (select sum(debit) from journal_lines l where l.entry_id = je.id) dr from journal_entries je where source_id = $1 order by source_type`, [je.id]);
    expect(out.map((r) => [r.source_type, r.currency, r.dr])).toEqual([["RESTATEMENT", "RWF", "145000.00"], ["RESTATEMENT_REVERSAL", "USD", "100.00"]]);
    expect([out[0].original_amount, out[0].original_currency, Number(out[0].exchange_rate)]).toEqual(["100.00", "USD", 1450]);
    const [orig] = await sql<{ reversed_by_id: string | null; currency: string }>("select reversed_by_id, currency from journal_entries where id = $1", [je.id]);
    expect(orig.currency).toBe("USD"); // the original is kept as it was, marked reversed
    expect(orig.reversed_by_id).toBeTruthy();
    const [ex] = await sql<Record<string, string>>("select e.exchange_rate, e.rwf_amount, je.currency, je.original_currency from expenses e join journal_entries je on je.source_id = e.id where e.reference = $1", [`EX-LEGACY-${stamp}`]);
    expect([Number(ex.exchange_rate), ex.rwf_amount, ex.currency, ex.original_currency]).toEqual([1800, "90000.00", "RWF", "GBP"]);
    // Nothing is waiting any more, and running it again posts nothing.
    await f.page.reload();
    await expect(f.page.getByTestId("fx-waiting")).toHaveCount(0);
    await f.close();
  });
});

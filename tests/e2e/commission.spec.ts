import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";

// Commissions, client passwords, the separate staff portal and employee numbers.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const PDF = path.join(__dirname, "sample.pdf");
const LIVE = { timeout: 20_000 };
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);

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

test.describe.serial("commissions, client passwords, staff portal, employee numbers", () => {
  test.describe.configure({ timeout: 150_000 });
  const cons = { name: `Commission Consultant ${stamp}`, email: `new.consultant.cm-${stamp}@example.test`, password: "Commission-own-2026" };
  let consEmp = "";

  test("client registration needs a matching, strong password; it's stored only as a hash", async ({ page }) => {
    const email = `reg-${stamp}@example.test`;
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Registration Tester");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Phone").fill(`+25073${String(stamp).slice(-7)}`);
    await page.getByLabel("Create Password").fill("Sunrise-Path-2026");
    await page.getByLabel("Confirm Password").fill("Sunrise-Path-2025");
    // Show / hide
    const pw = page.getByLabel("Create Password");
    await expect(pw).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show create password" }).click();
    await expect(pw).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide create password" }).click();
    await expect(pw).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Create account" }).click();
    await alert(page, "The passwords don't match");
    expect(await sql("select id from users where email = $1", [email])).toHaveLength(0);
    await page.getByLabel("Create Password").fill("short1");
    await page.getByLabel("Confirm Password").fill("short1");
    await page.getByRole("button", { name: "Create account" }).click();
    await alert(page, "at least 10 characters");
    await page.getByLabel("Create Password").fill("Sunrise-Path-2026");
    await page.getByLabel("Confirm Password").fill("Sunrise-Path-2026");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/portal/);
    const [u] = await sql<{ password_hash: string; employee_number: string | null }>("select password_hash, employee_number from users where email = $1", [email]);
    expect(u.password_hash).toMatch(/^\$2[aby]\$12\$/);
    expect(u.password_hash).not.toContain("Sunrise-Path-2026");
    expect(u.employee_number).toBeNull(); // clients don't get employee numbers
  });

  test("staff and admin sign in on their own portal; each role lands on its own dashboard; URLs don't cross roles", async ({ browser, page }) => {
    await page.goto("/staff/login");
    await expect(page.getByRole("heading", { name: "Staff sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an account" })).toHaveCount(0);
    // A client can't use the staff portal, and staff can't use the client portal.
    await page.getByLabel("Email").fill("client@firstflight.test");
    await page.getByLabel("Password", { exact: true }).fill(PW);
    await page.getByRole("button", { name: "Sign in" }).click();
    await alert(page, "This is the staff portal");
    await page.goto("/login");
    await page.getByLabel("Email").fill("finance@firstflight.test");
    await page.getByLabel("Password", { exact: true }).fill(PW);
    await page.getByRole("button", { name: "Sign in" }).click();
    await alert(page, "This is the client portal");
    await expect(page.getByRole("link", { name: "Go to the Staff portal sign-in" })).toBeVisible();
    // Signed out, a staff page sends you to the staff login.
    await page.goto("/staff/commissions");
    await expect(page).toHaveURL(/\/staff\/login\?next=%2Fstaff/);

    for (const [email, check] of [
      ["consultant@firstflight.test", (p: Page) => expect(p.getByText("My active applications")).toBeVisible()],
      ["finance@firstflight.test", (p: Page) => expect(p.getByRole("heading", { name: "Finance overview" })).toBeVisible()],
      ["admin@firstflight.test", (p: Page) => expect(p.getByText("Awaiting assignment").first()).toBeVisible()],
      ["content@firstflight.test", (p: Page) => expect(p).toHaveURL(/\/staff\/content/)],
    ] as const) {
      const s = await as(browser, email);
      await check(s.page);
      await s.close();
    }
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto("/staff/users");
    await expect(k.page).toHaveURL(/\/forbidden/);
    await k.page.goto("/portal");
    await expect(k.page).toHaveURL(/\/staff/);
    await k.close();
    const c = await as(browser, "client@firstflight.test");
    await c.page.goto("/staff/commissions");
    await expect(c.page).toHaveURL(/\/portal/);
    await c.close();

    // Password recovery on the staff portal: the same answer whether or not the account exists.
    await page.goto("/staff/forgot-password");
    await page.getByLabel("Email").fill("finance@firstflight.test");
    await page.getByRole("button", { name: "Email me a reset link" }).click();
    await ok(page, "If an account exists for this email");
    expect((await sql("select purpose from account_tokens t join users u on u.id = t.user_id where u.email = 'finance@firstflight.test' and t.purpose = 'RESET'")).length).toBeGreaterThan(0);
  });

  test("every staff and admin account has a unique employee number; new ones get the next automatically", async ({ browser }) => {
    const nums = await sql<{ employee_number: string | null }>("select employee_number from users where role <> 'CLIENT'");
    expect(nums.every((n) => n.employee_number && /^FF-EMP-\d{4,}$/.test(n.employee_number))).toBe(true);
    expect(new Set(nums.map((n) => n.employee_number)).size).toBe(nums.length);

    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/users");
    await a.page.getByLabel("Full name").fill(cons.name);
    await a.page.getByLabel("Email").fill(cons.email);
    await a.page.getByLabel("Role").first().selectOption("CONSULTANT");
    await a.page.getByRole("button", { name: "Create account" }).click();
    await ok(a.page, /Employee number: FF-EMP-\d{4}/);
    consEmp = (await a.page.getByRole("status").filter({ hasText: "Employee number" }).first().textContent())!.match(/FF-EMP-\d{4,}/)![0];
    const temp = (await a.page.getByTestId("temp-password").textContent())!.trim();
    expect(nums.map((n) => n.employee_number)).not.toContain(consEmp);
    // Search by employee number.
    await a.page.goto(`/staff/users?q=${consEmp}`);
    await expect(a.page.getByTestId("employee-number")).toHaveText([consEmp]);
    // The number never changes, even with a role change; the database refuses duplicates and edits.
    const row = a.page.locator("li", { hasText: cons.email });
    await row.getByText(`Manage ${cons.name}`).click();
    await row.getByLabel("Role").selectOption("FINANCE");
    await row.getByRole("button", { name: "Change role" }).click();
    await a.page.goto(`/staff/users?q=${consEmp}`);
    await expect(a.page.getByTestId("employee-number")).toHaveText([consEmp]);
    const r2 = a.page.locator("li", { hasText: cons.email });
    await r2.getByText(`Manage ${cons.name}`).click();
    await r2.getByLabel("Role").selectOption("CONSULTANT");
    await r2.getByRole("button", { name: "Change role" }).click();
    await expect(r2.getByRole("status").first()).toBeVisible();
    await expect(sql("update users set employee_number = 'FF-EMP-0001' where email = $1", [cons.email])).rejects.toThrow();
    expect((await sql<{ employee_number: string }>("select employee_number from users where email = $1", [cons.email]))[0].employee_number).toBe(consEmp);
    await a.close();

    // The new consultant chooses a password and sees their employee number.
    const n = await as(browser, cons.email, temp);
    await n.page.getByLabel("Temporary password").fill(temp);
    await n.page.getByLabel("New password", { exact: true }).fill(cons.password);
    await n.page.getByLabel("Repeat new password").fill(cons.password);
    await n.page.getByRole("button", { name: "Change password" }).click();
    await n.page.getByRole("link", { name: "Continue" }).click();
    await expect(n.page.getByTestId("dashboard-employee-number")).toContainText(consEmp);
    await n.page.goto("/staff/profile");
    await expect(n.page.getByTestId("profile-employee-number")).toHaveText(`Employee Number: ${consEmp}`);
    await n.close();
  });

  test("clients served before the platform: no commission at registration; one when Finance validates the initial payment, credited to the consultant who served them", async ({ browser }) => {
    const k2 = await as(browser, "consultant2@firstflight.test"); // Yves registers; the commission consultant served them
    for (const i of [1, 2]) {
      await k2.page.goto("/staff/clients/new?existing=1");
      await k2.page.getByLabel("Full name").fill(`Served Client ${i} ${stamp}`);
      await k2.page.getByLabel("Email", { exact: true }).fill(`served${i}-${stamp}@example.test`);
      await k2.page.getByLabel("Phone (with country code)").fill(`+25072${i}${String(stamp).slice(-6)}`);
      await k2.page.getByLabel("Service being received").selectOption({ label: "MSc Data Science, University of Manitoba" });
      const served = k2.page.getByLabel("Consultant Who Served This Client");
      await expect(served.locator("option", { hasText: "Yves Ndayisaba (you)" })).toHaveCount(1);
      await served.selectOption((await served.locator("option", { hasText: cons.name }).getAttribute("value"))!);
      await k2.page.getByLabel("Actual current stage").selectOption("PROCESSING");
      await k2.page.getByLabel("Date this stage was reached (if known)").fill(daysAgo(40 - i));
      await k2.page.getByLabel("Currency").selectOption("USD");
      const pay = k2.page.getByTestId("previous-payment").first();
      await pay.getByLabel("Amount").fill("450");
      await pay.getByLabel("Date paid").fill(daysAgo(200));
      await pay.getByLabel("Reference").fill(`CMOLD-${i}-${stamp}`);
      await k2.page.getByLabel("Signed contract (scan)").setInputFiles(PDF);
      await k2.page.getByLabel("Date the contract was signed").fill(daysAgo(190));
      await k2.page.getByLabel("Offer letter", { exact: true }).setInputFiles(PDF);
      await k2.page.getByLabel("Visa", { exact: true }).setInputFiles(PDF);
      await k2.page.getByRole("button", { name: "Register existing client" }).click();
      await ok(k2.page, /open at Processing/);
    }
    // Registered, but the initial payment isn't approved yet: no commission.
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto(`/staff/commissions?q=${encodeURIComponent(`Served Client`)}`);
    const rows = f.page.getByRole("region", { name: "All commission records" }).getByTestId("commission-row").filter({ hasText: String(stamp) });
    await expect(rows).toHaveCount(0);
    // Finance confirms each schedule and validates the previous payment that settles instalment 1: the commission is generated.
    const apps = await sql<{ id: string }>("select a.id from applications a join users u on u.id = a.client_id where u.email like $1 order by u.email", [`served%-${stamp}@example.test`]);
    expect(apps).toHaveLength(2);
    for (const { id } of apps) {
      await f.page.goto(`/staff/applications/${id}`);
      const sr = f.page.getByTestId("schedule-row");
      await sr.nth(0).getByLabel(/Paid before the platform/).check();
      await f.page.getByRole("button", { name: "Confirm schedule and issue the first invoice" }).click();
      await expect(f.page.getByRole("status").first()).toBeVisible();
      await f.page.reload();
      await f.page.getByTestId("historical-payment").first().getByRole("button", { name: "Validate payment" }).click();
      await ok(f.page, /Validated against instalment 1/);
    }
    await f.page.goto(`/staff/commissions?q=${encodeURIComponent(`Served Client`)}`);
    await expect(rows).toHaveCount(2);
    for (const r of await rows.all()) {
      await expect(r).toContainText(cons.name);
      await expect(r).not.toContainText("Yves Ndayisaba");
      await expect(r.getByTestId("commission-amount")).toHaveText("20,000 RWF");
      await expect(r.getByTestId("commission-status")).toHaveText("Approved / Earned");
      await expect(r.getByTestId("commission-trigger")).toContainText("450");
      await expect(r.getByTestId("commission-approved-on")).not.toHaveText("-");
    }
    // Earned at once: booked as owed (Dr Consultant commissions, Cr Commissions payable).
    const acc = await sql<{ d: string }>("select sum(l.debit)::text d from journal_entries e join journal_lines l on l.entry_id = e.id join ledger_accounts ac on ac.id = l.account_id where e.source_type = 'COMMISSION_ACCRUAL' and ac.code = '5000' and e.source_ref in (select reference from commissions where application_id = any($1))", [apps.map((a) => a.id)]);
    expect(Number(acc[0].d)).toBe(40000);
    // The database refuses a second commission for the same application.
    const [one] = await sql<{ reference: string }>("select reference from commissions where application_id = $1", [apps[0].id]);
    await expect(sql("insert into commissions (id, reference, kind, consultant_id, client_id, application_id, amount, currency, status, earned_on) select gen_random_uuid()::text, reference || '-X', kind, consultant_id, client_id, application_id, amount, currency, 'EARNED', earned_on from commissions where reference = $1", [one.reference])).rejects.toThrow(/commissions_one_per_service/);
    await k2.page.goto("/staff/commissions");
    await expect(k2.page.getByTestId("commission-row").filter({ hasText: String(stamp) })).toHaveCount(0);

    // Admin corrects the consultant (audited), then puts it back.
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/commissions?q=" + encodeURIComponent(`Served Client 1 ${stamp}`));
    await a.page.getByRole("region", { name: "All commission records" }).getByRole("link", { name: /FF-SA-\d{4}-\d{4}/ }).first().click();
    await a.page.waitForURL(/\/staff\/applications\//);
    const box = a.page.getByTestId("served-by-box");
    await expect(box.getByTestId("served-by-name")).toContainText(cons.name);
    for (const [to, reason] of [["Yves Ndayisaba", "Entered with the wrong consultant"], [cons.name, "Checked the paper file: it was the original consultant"]] as const) {
      if (!(await box.locator("details").evaluate((d) => (d as HTMLDetailsElement).open))) await box.getByText(/Correct the consultant who served this client/).click();
      const sel = box.getByLabel("Consultant Who Served This Client");
      await sel.selectOption((await sel.locator("option", { hasText: to }).getAttribute("value"))!);
      await box.getByLabel("Reason for the change").fill(reason);
      await box.getByRole("button", { name: "Save consultant" }).click();
      await ok(a.page, new RegExp(`${to} is now recorded`));
    }
    await a.page.goto("/staff/activity?q=" + encodeURIComponent("changed the consultant who served"));
    await expect(a.page.getByText(/changed the consultant who served FF-SA-\d{4}-\d{4} from .* to Yves Ndayisaba .*commission CM-\d{4}-\d{4} moved/).first()).toBeVisible();
    await f.close(); await k2.close(); await a.close();
  });

  test("approve, partial and full payments, an adjustment; the consultant's balance and history follow, live", async ({ browser }) => {
    const n = await as(browser, cons.email, cons.password);
    await n.page.goto("/staff/commissions");
    await expect(n.page.getByRole("heading", { name: "My Commissions" })).toBeVisible();
    await expect(n.page.getByText(/as soon as Finance approves the payment that settles the client's initial instalment/)).toBeVisible();
    await expect(n.page.getByTestId("sum-pending")).toHaveText("0 RWF");
    await expect(n.page.getByTestId("sum-earned")).toHaveText("40,000 RWF");
    await expect(n.page.getByTestId("sum-outstanding")).toHaveText("40,000 RWF");
    await expect(n.page.getByRole("button", { name: /Verify|Approve|Record commission payment|Reverse/ })).toHaveCount(0); // read-only for consultants
    await expect(n.page.getByTestId("commission-approved-on")).toHaveCount(2);

    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/commissions");
    const ap = f.page.getByRole("region", { name: /Earned, to approve/ });
    for (const r of await ap.getByTestId("commission-row").filter({ hasText: cons.name }).all()) await r.getByRole("checkbox").check();
    await ap.getByRole("button", { name: "Approve selected for payment" }).click();
    await ok(f.page, "2 commissions approved for payment");
    await f.page.reload();
    const bal = f.page.getByTestId("consultant-balance").filter({ hasText: cons.name });
    await expect(bal.getByTestId("balance-outstanding")).toHaveText("40,000 RWF");
    await expect(bal.getByTestId("balance-payable")).toHaveText("40,000 RWF");

    // Partial payment: the consultant is told without reloading.
    await bal.getByText(`Record a commission payment to ${cons.name}`).click();
    await bal.getByLabel("Amount (RWF)").first().fill("15000");
    await bal.getByLabel("Payment reference").fill(`MOMO-A-${stamp}`);
    await bal.getByLabel("Payment date").fill(today());
    await bal.getByRole("button", { name: "Record commission payment" }).click();
    await ok(f.page, /Outstanding balance: 25,000 RWF/);
    await expect(n.page.getByTestId("live-notice").filter({ hasText: "Commission payment recorded" })).toBeVisible(LIVE);
    await expect(n.page.getByTestId("live-notice").filter({ hasText: "Your commission payment of 15,000 RWF has been recorded successfully. Your outstanding commission balance has been updated." })).toBeVisible();
    await expect(n.page.getByTestId("sum-outstanding")).toHaveText("25,000 RWF", LIVE);
    await expect(n.page.getByTestId("commission-status").filter({ hasText: "Partially paid" })).toHaveCount(1);

    // Too much is refused.
    await f.page.reload();
    await bal.getByText(`Record a commission payment to ${cons.name}`).click();
    await bal.getByLabel("Amount (RWF)").first().fill("30000");
    await bal.getByLabel("Payment reference").fill(`MOMO-X-${stamp}`);
    await bal.getByLabel("Payment date").fill(today());
    await bal.getByRole("button", { name: "Record commission payment" }).click();
    await alert(f.page, "more than the approved, unpaid commission");

    // A deduction with its reason.
    await f.page.reload();
    await bal.getByText(`Add an adjustment for ${cons.name}`).click();
    await bal.getByLabel("Add or deduct").selectOption("deduct");
    await bal.getByLabel("Amount (RWF)").last().fill("5000");
    await bal.getByLabel("Reason").fill("Advance already received in cash");
    await bal.getByRole("button", { name: "Record adjustment" }).click();
    await ok(f.page, /Adjustment CM-\d{4}-\d{4} recorded/);
    await f.page.reload();
    await expect(bal.getByTestId("balance-outstanding")).toHaveText("20,000 RWF");
    await expect(bal.getByTestId("balance-payable")).toHaveText("20,000 RWF");

    // Full payment of the rest.
    await bal.getByText(`Record a commission payment to ${cons.name}`).click();
    await expect(bal.getByLabel("Amount (RWF)").first()).toHaveValue("20000.00");
    await bal.getByLabel("Payment reference").fill(`MOMO-B-${stamp}`);
    await bal.getByLabel("Payment date").fill(today());
    await bal.getByRole("button", { name: "Record commission payment" }).click();
    await ok(f.page, /Outstanding balance: 0 RWF/);

    await n.page.reload();
    await expect(n.page.getByTestId("sum-earned")).toHaveText("35,000 RWF");
    await expect(n.page.getByTestId("sum-paid")).toHaveText("35,000 RWF");
    await expect(n.page.getByTestId("sum-outstanding")).toHaveText("0 RWF");
    await expect(n.page.getByTestId("commission-status").filter({ hasText: /^Paid$/ })).toHaveCount(3); // two services + the settled deduction
    const hist = n.page.getByTestId("my-payment");
    await expect(hist).toHaveCount(2);
    await expect(hist.first()).toContainText(`MOMO-B-${stamp}`);
    await expect(hist.first()).toContainText("Balance after: 0 RWF");
    await expect(hist.last()).toContainText("15,000 RWF");
    await expect(hist.last()).toContainText("Balance after: 25,000 RWF");
    await expect(n.page.getByRole("region", { name: "Adjustments" })).toContainText("Advance already received in cash");

    // Both payments clear the commissions payable booked when the commissions were earned.
    await f.page.goto(`/staff/accounting/journal?currency=RWF&source=COMMISSION_PAYMENT&q=${encodeURIComponent(cons.name)}&from=2020-01-01`);
    await expect(f.page.getByTestId("journal-entry")).toHaveCount(2);
    await expect(f.page.getByTestId("journal-totals")).toContainText("debits 35,000.00 RWF");
    await expect(f.page.getByTestId("journal-entry").first()).toContainText("Commissions payable");
    const pay2100 = await sql<{ bal: string }>("select coalesce(sum(l.credit - l.debit), 0)::text bal from journal_lines l join ledger_accounts ac on ac.id = l.account_id join journal_entries e on e.id = l.entry_id where ac.code = '2100' and (e.source_ref in (select reference from commissions c join users u on u.id = c.consultant_id where u.email = $1) or e.source_ref in (select reference from commission_payments p join users u on u.id = p.consultant_id where u.email = $1))", [cons.email]);
    expect(Number(pay2100[0].bal)).toBe(0); // earned 40,000 − deduction 5,000 − paid 35,000

    // Report and audit.
    await f.page.goto("/staff/commissions/report");
    const rr = f.page.getByTestId("report-row").filter({ hasText: consEmp });
    await expect(rr).toContainText(cons.name);
    await expect(rr).toContainText("35,000 RWF");
    const csv = await f.page.request.get(`/staff/commissions/report/csv?from=${daysAgo(60)}&to=${today()}`);
    expect(csv.status()).toBe(200);
    const text = await csv.text();
    expect(text).toContain(`${consEmp},${cons.name},2,40000.00,0.00,-5000.00,0.00,35000.00,0.00`);
    expect(text).toContain("Initial payment,Currency,Payment approved");
    expect(text).toMatch(new RegExp(`CM-\\d{4}-\\d{4},${cons.name},Served Client 1 ${stamp},FF-SA-\\d{4}-\\d{4},STUDY,450.00,USD,\\d{4}-\\d{2}-\\d{2},20000.00,Paid,`));
    await expect(f.page.getByTestId("commission-report-details")).toContainText(`Served Client 1 ${stamp}`);
    expect((await n.page.request.get(`/staff/commissions/report/csv?from=${daysAgo(60)}&to=${today()}`)).status()).toBe(404);
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/activity?q=" + encodeURIComponent(cons.name));
    await expect(a.page.getByText(/recorded commission payment CP-\d{4}-\d{4} of 15,000 RWF/).first()).toBeVisible();
    await expect(a.page.getByText(/deducted 5,000 RWF from .*Advance already received in cash/).first()).toBeVisible();
    await expect(a.page.getByText(/Commission CM-\d{4}-\d{4} of 20,000 RWF earned by .*: Finance approved the initial payment/).first()).toBeVisible();
    await n.close(); await f.close(); await a.close();
  });

  test("a refunded initial payment: Finance reverses the commission (reason required, audited); what was paid becomes a deduction", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto(`/staff/commissions?consultant=${(await sql<{ id: string }>("select id from users where email = $1", [cons.email]))[0].id}`);
    const rv = f.page.getByRole("region", { name: "Reverse a commission" });
    const [c1] = await sql<{ reference: string; paid_amount: string }>("select c.reference, c.paid_amount from commissions c join users u on u.id = c.client_id where u.email = $1 and c.kind = 'SERVICE'", [`served1-${stamp}@example.test`]);
    expect(c1.paid_amount).toBe("20000.00");
    await rv.getByLabel("Commission").selectOption((await rv.getByLabel("Commission").locator("option", { hasText: c1.reference }).getAttribute("value"))!);
    await rv.getByLabel("Reason").fill("x");
    await rv.getByRole("button", { name: "Reverse commission" }).click();
    await alert(f.page, "Give the reason for the reversal");
    await rv.getByLabel("Reason").fill("Initial payment refunded to the client");
    await rv.getByRole("button", { name: "Reverse commission" }).click();
    await ok(f.page, new RegExp(`Commission ${c1.reference} reversed. 20,000 RWF already paid is deducted from the next commissions`));
    const [r] = await sql<{ status: string; cancel_reason: string }>("select status, cancel_reason from commissions where reference = $1", [c1.reference]);
    expect(r).toEqual({ status: "REVERSED", cancel_reason: "Initial payment refunded to the client" });
    const [rec] = await sql<{ amount: string; status: string }>("select amount, status from commissions where kind = 'ADJUSTMENT' and reason like $1", [`Recovery of ${c1.reference}%`]);
    expect(rec).toEqual({ amount: "-20000.00", status: "ADJUSTED" });
    // Reversing again is refused; the books follow (the deduction reduces the expense and the payable).
    expect((await sql("select 1 from journal_entries where source_type = 'COMMISSION_ACCRUAL' and description like $1", [`Commission no longer owed%`])).length).toBeGreaterThan(0);
    await f.page.reload();
    await expect(f.page.getByRole("region", { name: "All commission records" }).locator(`[data-testid="commission-row"][data-ref="${c1.reference}"]`).getByTestId("commission-status").first()).toHaveText("Reversed");

    const n = await as(browser, cons.email, cons.password);
    await n.page.goto("/staff/commissions");
    await expect(n.page.getByTestId("sum-outstanding")).toHaveText("-20,000 RWF");
    await expect(n.page.getByText(/Recovery of CM-/)).toBeVisible();
    await expect(n.page.getByRole("button", { name: "Reverse commission" })).toHaveCount(0);
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/activity?q=" + encodeURIComponent("reversed commission"));
    await expect(a.page.getByText(new RegExp(`reversed commission ${c1.reference} \\(20,000 RWF\\): Initial payment refunded`)).first()).toBeVisible();
    await n.close(); await f.close(); await a.close();
  });

  test("the commission amount is configurable by Finance or Admin, and audited", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/commissions");
    await expect(a.page.getByTestId("commission-rate")).toHaveText("20,000 RWF");
    await a.page.locator("#rate").fill("25000");
    await a.page.getByRole("button", { name: "Save commission amount" }).click();
    await ok(a.page, "Standard commission set to 25,000 RWF");
    await a.page.reload();
    await expect(a.page.getByTestId("commission-rate")).toHaveText("25,000 RWF");
    await expect(a.page.getByTestId("commission-every")).toHaveText("no commission");
    await a.page.locator("#rate").fill("20000");
    await a.page.getByRole("button", { name: "Save commission amount" }).click();
    await ok(a.page, "Standard commission set to 20,000 RWF");
    await a.page.reload();
    await expect(a.page.getByTestId("commission-every")).toHaveText("no commission");
    await a.page.goto("/staff/activity?q=" + encodeURIComponent("changed the standard commission"));
    await expect(a.page.getByText(/changed the standard commission from 20,000 RWF to 25,000 RWF/).first()).toBeVisible();
    await a.close();
  });
});

test("the sidebar shows Commissions once for Finance and for Admin, and My commissions for consultants", async ({ browser }) => {
  for (const [email, name] of [["finance@firstflight.test", "Commissions"], ["admin@firstflight.test", "Commissions"], ["consultant@firstflight.test", "My commissions"]] as const) {
    const s = await as(browser, email);
    const nav = s.page.getByRole("navigation", { name: "Sections" });
    await expect(nav.getByRole("link", { name: new RegExp(`^${name}( \\d+)?`) })).toHaveCount(1);
    await expect(nav.getByRole("link", { name: /commission/i })).toHaveCount(1); // reports open from the Commissions page
    if (email.startsWith("consultant")) {
      // One entry for registering clients: the form itself offers "existing client served before the platform".
      await expect(nav.getByRole("link", { name: "Register existing client" })).toHaveCount(0);
      await nav.getByRole("link", { name: "Register a client" }).click();
      await s.page.getByLabel(/An existing client served manually before the platform/).check();
      await expect(s.page.getByLabel("Service being received")).toBeVisible();
    }
    await s.close();
  }
});

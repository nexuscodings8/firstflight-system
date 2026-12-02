import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { loginPath, notLogin } from "./portal";

// Dedicated visa processing workflow (six stages, configured per visa category) and consultant payment entry
// with Finance/Admin approval, both tied to the same schedule, multi-currency snapshots and the books.
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const who = { name: "Diane Mukamana", email: `diane-${stamp}@example.test`, phone: `+25072${String(stamp).slice(-7)}`, password: "Diane-Pass-2026!" };
const PDF = path.join(__dirname, "sample.pdf");
const today = () => new Date(Date.now() + 2 * 3_600_000).toISOString().slice(0, 10);
const DOCS = ["Valid passport", "Recent passport photo", "Completed application form", "Bank statements for the last 6 months", "Travel itinerary", "Accommodation details"];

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
const commissionsOf = (id: string) => sql<Record<string, string>>("select c.kind, c.status, c.amount, c.trigger_amount, c.trigger_currency, c.payment_id, c.payment_approved_at, u.email consultant from commissions c join users u on u.id = c.consultant_id where c.application_id = $1", [id]);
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
const ok = (p: Page | Locator, t: string | RegExp) => expect(p.getByRole("status").filter({ hasText: t }).first()).toBeVisible();
const alert = (p: Page | Locator, t: string | RegExp) => expect(p.getByRole("alert").filter({ hasText: t }).first()).toBeVisible();
const stageOf = async (id: string) => (await sql<{ visa_stage: string; status: string }>("select visa_stage, status from applications where id = $1", [id]))[0];
const notes = (userEmail: string | null, title: string) => sql<{ n: number }>(`select count(*)::int n from notifications n left join users u on u.id = n.user_id where n.title = $1 ${userEmail ? "and u.email = $2" : "and n.role is not null"}`, userEmail ? [title, userEmail] : [title]).then((r) => r[0].n);
async function createClient(browser: Browser, c: typeof who, listing: string) {
  const a = await as(browser, "admin@firstflight.test");
  await a.page.goto("/staff/clients/new");
  await a.page.getByLabel("Full name").fill(c.name);
  await a.page.getByLabel("Email", { exact: true }).fill(c.email);
  await a.page.getByLabel("Phone (with country code)").fill(c.phone);
  await a.page.getByLabel("Open an application for (optional)").selectOption({ label: listing });
  await a.page.getByRole("button", { name: "Create client account" }).click();
  const activation = (await a.page.getByTestId("activation-link").textContent())!.trim();
  await a.close();
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(new URL(activation).pathname + new URL(activation).search);
  await p.getByLabel("Create Password", { exact: true }).fill(c.password);
  await p.getByLabel("Confirm Password", { exact: true }).fill(c.password);
  await p.getByRole("button", { name: "Activate and sign in" }).click();
  await p.waitForURL(/\/portal/);
  await ctx.close();
  const [r] = await sql<{ id: string; reference: string }>("select a.id, a.reference from applications a join users u on u.id = a.client_id where u.email = $1", [c.email]);
  return r;
}

test.describe.serial("visa processing workflow and consultant payment entry", () => {
  test.describe.configure({ timeout: 180_000 });
  let appId = "", ref = "";

  test("Admin configures visa categories and forms; changes reach new applications only", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/visa-services");
    const transit = a.page.getByTestId("visa-category").filter({ hasText: "Transit" });
    await expect(transit).toContainText("appointment not required");
    const tourist = a.page.getByTestId("visa-category").filter({ hasText: "Tourist" });
    await tourist.locator("summary").click();
    await tourist.getByLabel("Processing requirements (shown to staff and the client)").fill(`Bring the original passport ${stamp}`);
    await tourist.getByRole("button", { name: "Save Tourist" }).click();
    await ok(tourist, "New applications use it");
    // The UK tourist form gets a new question: a new version.
    const form = a.page.getByTestId("visa-form-config").filter({ hasText: "UK visitor visa application form" });
    await form.locator("summary").click();
    await form.getByRole("button", { name: "Add a question" }).click();
    const n = await form.getByTestId("form-question").count();
    await form.getByLabel(`Question ${n}`, { exact: true }).fill("Emergency contact phone");
    await form.getByRole("button", { name: "Save as a new version" }).click();
    await ok(form, "saved as a new version");
    expect((await sql<{ version: number }>("select version from visa_forms where title = 'UK visitor visa application form'"))[0].version).toBe(2);
    // A visa form must have valid questions; outcomes need an approval and a refusal.
    const add = a.page.locator("details", { hasText: "Add a visa category" });
    await add.locator("summary").click();
    await add.getByLabel("Category name").fill(`Student visa ${stamp}`);
    await add.getByLabel(/Decision outcomes/).fill("Granted = APPROVED");
    await add.getByRole("button", { name: "Add the category" }).click();
    await alert(add, "one APPROVED and one REJECTED");
    await add.getByLabel(/Decision outcomes/).fill("Granted = APPROVED\nRefused = REJECTED");
    await add.getByLabel("Appointment", { exact: true }).selectOption("OPTIONAL");
    await add.getByRole("button", { name: "Add the category" }).click();
    await ok(add, "added");
    expect((await sql<{ appointment_requirement: string }>("select appointment_requirement from visa_categories where name = $1", [`Student visa ${stamp}`]))[0].appointment_requirement).toBe("OPTIONAL");
    expect((await sql<{ n: number }>("select count(*)::int n from activities where action like 'visa_config.%' and created_at > now() - interval '5 minutes'"))[0].n).toBeGreaterThanOrEqual(3);
    await a.close();
  });

  test("Stage 1: a visa request creates its own visa application, with the category's requirements copied", async ({ browser }) => {
    const r = await createClient(browser, who, "UK Standard Visitor visa (tourism)");
    appId = r.id; ref = r.reference;
    expect((await stageOf(appId)).visa_stage).toBe("REQUEST");
    const [vc] = await sql<Record<string, string>>("select category_name, destination_iso, appointment_requirement, biometrics_requirement, processing_notes from visa_cases where application_id = $1", [appId]);
    expect([vc.category_name, vc.destination_iso, vc.appointment_requirement, vc.processing_notes]).toEqual(["Tourist", "GB", "REQUIRED", `Bring the original passport ${stamp}`]);
    // Admin changes the category afterwards: this application keeps what it started with.
    await sql("update visa_categories set appointment_requirement = 'NOT_REQUIRED' where name = 'Tourist'");
    expect((await sql<{ a: string }>("select appointment_requirement a from visa_cases where application_id = $1", [appId]))[0].a).toBe("REQUIRED");
    await sql("update visa_categories set appointment_requirement = 'REQUIRED' where name = 'Tourist'");
    // A transit visa (another category) needs no appointment or biometrics.
    const t = await createClient(browser, { name: "Jean Bosco Transit", email: `transit-${stamp}@example.test`, phone: `+25078${String(stamp + 7).slice(-7)}`, password: "Transit-Pass-2026!" }, "UK transit: check whether you need a visa");
    const [tc] = await sql<Record<string, string>>("select appointment_status, biometrics_status from visa_cases where application_id = $1", [t.id]);
    expect([tc.appointment_status, tc.biometrics_status]).toEqual(["NOT_REQUIRED", "NOT_REQUIRED"]);

    const c = await as(browser, who.email, who.password);
    await c.page.goto(`/portal/applications/${appId}`);
    await expect(c.page.getByTestId("visa-tracker").locator('[data-stage="REQUEST"]')).toHaveAttribute("data-state", "In progress");
    await expect(c.page.getByTestId("visa-flow")).toContainText("Waiting for a consultant to be assigned");
    await c.close();
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto("/staff/available");
    await k.page.getByTestId("available-client").filter({ hasText: who.name }).getByRole("button", { name: "Assign to myself" }).click();
    await ok(k.page, /is now assigned to you/);
    expect((await stageOf(appId)).visa_stage).toBe("DOCUMENTS");
    await k.close();
  });

  test("Stage 2: documents valid / invalid / missing; the form is issued only after validation", async ({ browser }) => {
    const c = await as(browser, who.email, who.password);
    await c.page.goto(`/portal/applications/${appId}`);
    for (const d of DOCS) {
      const f = c.page.locator("form", { has: c.page.getByLabel(`Choose a file for ${d}`, { exact: true }) });
      await f.getByLabel(`Choose a file for ${d}`, { exact: true }).setInputFiles(PDF);
      await f.getByRole("button", { name: "Upload" }).click();
      await expect(f.getByRole("status")).toBeVisible();
    }
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(`/staff/applications/${appId}`);
    // One document is invalid: the client is told what to correct.
    const bad = k.page.locator("li", { hasText: "Bank statements for the last 6 months" }).first();
    await bad.getByLabel("Reason for rejecting Bank statements for the last 6 months").fill("Statements must cover 6 full months");
    await bad.getByRole("button", { name: "Reject" }).click();
    await ok(k.page, "rejected");
    for (const d of DOCS.filter((x) => !x.startsWith("Bank"))) {
      await k.page.getByRole("button", { name: `Verify ${d}`, exact: true }).click();
      await ok(k.page, `${d} verified`);
    }
    expect((await sql<{ n: number }>("select count(*)::int n from visa_form_responses where application_id = $1", [appId]))[0].n).toBe(0); // not before validation
    expect(await notes(who.email, "Document invalid: please correct it")).toBe(1);
    await c.page.reload();
    await expect(c.page.getByTestId("visa-doc-summary")).toContainText("Invalid: 1");
    const f = c.page.locator("form", { has: c.page.getByLabel("Choose a file for Bank statements for the last 6 months", { exact: true }) });
    await f.getByLabel("Choose a file for Bank statements for the last 6 months", { exact: true }).setInputFiles(PDF);
    await f.getByRole("button", { name: "Upload" }).click();
    await expect(f.getByRole("status")).toBeVisible();
    // Finance can't invoice before the form is completed.
    const fin = await as(browser, "finance@firstflight.test");
    await fin.page.goto(`/staff/applications/${appId}`);
    await fin.page.getByRole("button", { name: "Generate the invoice" }).click();
    await alert(fin.page, "invoiced once the client has submitted the visa form");
    await fin.close();
    await k.page.reload();
    await k.page.getByRole("button", { name: "Verify Bank statements for the last 6 months", exact: true }).click();
    await ok(k.page, "the visa form was sent to the client");
    const [resp] = await sql<{ title: string; form_version: number }>("select title, form_version from visa_form_responses where application_id = $1", [appId]);
    expect([resp.title, resp.form_version]).toEqual(["UK visitor visa application form", 2]); // the UK form beats the any-destination one
    expect(await notes(who.email, "Your visa application form is ready")).toBe(1);
    await k.close(); await c.close();
  });

  test("Stage 3: the client completes the form; Finance is notified and sets the invoice and payment condition", async ({ browser }) => {
    const c = await as(browser, who.email, who.password);
    await c.page.goto(`/portal/applications/${appId}`);
    const vf = c.page.getByTestId("visa-step-3");
    await vf.getByLabel(/Full name as in passport/).fill(who.name);
    await vf.getByLabel(/Passport number/).fill("PC1234567");
    await vf.getByLabel(/Passport expiry date/).fill("2031-05-01");
    await vf.getByLabel(/Intended travel date/).fill("2027-03-10");
    await vf.getByLabel(/Have you ever been refused a visa/).selectOption("No");
    await vf.getByLabel(/Address in the UK/).fill("12 Baker Street, London");
    await vf.getByLabel(/Who pays for the trip/).selectOption("Myself");
    await expect(vf.getByLabel(/Emergency contact phone/)).toHaveAttribute("required", ""); // the question Admin added
    await vf.getByLabel(/Emergency contact phone/).fill("+250788000999");
    await vf.getByRole("button", { name: "Submit the visa form" }).click();
    await ok(c.page, "Visa form submitted");
    expect((await stageOf(appId)).visa_stage).toBe("FORM_COMPLETED");
    expect(await notes(null, "Visa form completed: invoice to generate")).toBeGreaterThanOrEqual(1);

    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/finance");
    await expect(f.page.getByTestId("visa-to-invoice")).toContainText(ref);
    await f.page.goto(`/staff/applications/${appId}`);
    await expect(f.page.getByTestId("visa-form-answers")).toContainText("12 Baker Street, London");
    await f.page.locator("#sch-total").fill("300");
    await f.page.locator("#sl-0").fill("Visa service deposit");
    await f.page.locator("#sa-0").fill("200");
    await f.page.getByRole("button", { name: "Add an instalment" }).click();
    await f.page.locator("#sl-1").fill("Visa service balance");
    await f.page.locator("#sa-1").fill("100");
    await expect(f.page.locator("#sc-1")).toHaveValue("VSTAGE:APPOINTMENT");
    await f.page.locator("#sch-reason").fill("Priority appointment service added");
    await f.page.getByRole("button", { name: "Generate the invoice" }).click();
    await ok(f.page, /Invoiced now: INV-/);
    expect(await notes(who.email, "Invoice generated for your visa application")).toBe(1);
    await f.close();

    // A pending payment doesn't move the application on.
    await c.page.reload();
    const inv = c.page.locator("li", { hasText: "Instalment 1 of 2: Visa service deposit" }).first();
    await inv.getByText(/I've paid INV-/).click();
    await inv.getByLabel("Transaction reference").fill(`VD-${stamp}`);
    await inv.getByLabel("Date paid").fill(today());
    await inv.getByLabel(/Proof of payment/).setInputFiles(PDF);
    await inv.getByRole("button", { name: /submit payment for INV-/i }).click();
    await ok(c.page, /Finance/);
    expect((await stageOf(appId)).visa_stage).toBe("FORM_COMPLETED");
    await c.page.reload();
    await expect(c.page.getByTestId("visa-payment-wait")).toBeVisible();
    // No commission on issuing the invoice or on a payment only submitted.
    expect(await commissionsOf(appId)).toHaveLength(0);
    await c.close();
  });

  test("Stage 3 → 4: Finance approves the required payment and the application moves on by itself", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/finance/verify");
    const card = f.page.locator("article", { hasText: `VD-${stamp}` });
    await card.getByRole("button", { name: "Approve payment" }).click();
    await expect(card).toHaveCount(0);
    expect((await stageOf(appId)).visa_stage).toBe("APPOINTMENT");
    expect(await notes("consultant@firstflight.test", "Visa application moved on")).toBeGreaterThanOrEqual(1);
    // The balance became payable at this stage.
    expect((await sql<{ n: number }>("select count(*)::int n from invoices where application_id = $1 and description like '%Visa service balance%'", [appId]))[0].n).toBe(1);
    // Approving the payment that settles the initial instalment generates the consultant's commission, once.
    const cm = await commissionsOf(appId);
    expect(cm).toHaveLength(1);
    expect(cm[0]).toMatchObject({ kind: "SERVICE", status: "EARNED", amount: "20000.00", trigger_amount: "200.00", trigger_currency: "USD", consultant: "consultant@firstflight.test" });
    expect(cm[0].payment_id).toBeTruthy();
    expect(cm[0].payment_approved_at).toBeTruthy();
    expect(await notes("consultant@firstflight.test", "Commission earned")).toBeGreaterThanOrEqual(1);
    await f.close();
  });

  test("Stage 4: appointment and biometrics; the embassy submission waits for them and for the balance", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(`/staff/applications/${appId}`);
    const vf = k.page.getByTestId("visa-flow");
    await vf.getByText("Record the embassy submission").click();
    await vf.getByLabel("Embassy or visa centre").fill("UK Visa Application Centre, Kigali");
    await vf.getByRole("button", { name: "Record the submission" }).click();
    await alert(vf, "Complete the appointment and the biometrics first");
    const step = k.page.getByTestId("visa-step-4");
    await step.getByLabel("Date", { exact: true }).fill("2027-01-15");
    await step.getByLabel("Time (Kigali)").fill("09:30");
    await step.getByLabel("Location").fill("VFS Global, Kigali Heights");
    await step.getByLabel("Instructions for the client").fill("Bring your passport and the appointment letter.");
    await step.getByRole("button", { name: "Save and notify the client" }).click();
    await expect(k.page.getByTestId("visa-appointment-status")).toContainText("Scheduled: 15 Jan 2027, 09:30");
    expect(await notes(who.email, "Your visa appointment is scheduled")).toBe(1);
    await k.page.reload();
    await k.page.getByRole("button", { name: "Mark the appointment completed" }).click();
    await expect(k.page.getByTestId("visa-appointment-status")).toContainText("Completed");
    await k.page.reload();
    // Biometrics are required for tourist visas: a consultant can't skip them.
    await expect(k.page.getByText("Mark the biometrics not required")).toHaveCount(0);
    await k.page.getByRole("button", { name: "Mark the biometrics completed" }).click();
    await expect(k.page.getByTestId("visa-biometrics-status")).toHaveText("Completed");
    expect(await notes(who.email, "Biometrics completed")).toBe(1);
    await k.page.reload();
    const vf2 = k.page.getByTestId("visa-flow");
    await vf2.getByText("Record the embassy submission").click();
    await vf2.getByLabel("Embassy or visa centre").fill("UK Visa Application Centre, Kigali");
    await vf2.getByRole("button", { name: "Record the submission" }).click();
    await alert(vf2, "Instalment 2 (Visa service balance) must be paid");
    await k.close();
  });

  test("Consultant records the balance the client paid in cash (RWF); Finance approves; the books and the schedule update", async ({ browser }) => {
    // 100 USD in RWF at today's USD rate (other tests may have set a new one).
    const [{ rate }] = await sql<{ rate: string }>("select rate from exchange_rates where currency = 'USD' and effective_from <= now() order by effective_from desc, created_at desc limit 1");
    const rwf = String(Math.round(Number(rate) * 100)), rwfText = `${Number(rwf).toLocaleString("en-US")}.00 RWF`;
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(`/staff/applications/${appId}`);
    await k.page.getByTestId("record-payment-link").click();
    await expect(k.page.getByTestId("instalment-table")).toContainText("Visa service balance");
    await k.page.getByLabel("Instalment 2: Visa service balance").check();
    await k.page.getByLabel("Amount received").fill(rwf);
    await k.page.getByLabel("Currency", { exact: true }).selectOption("RWF");
    await k.page.getByLabel("Date the client paid").fill(today());
    await k.page.getByLabel("Payment method").selectOption("CASH");
    await k.page.getByLabel("Transaction reference or payment description").fill(`CASH-${stamp}`);
    await k.page.getByLabel(/Receipt or evidence/).setInputFiles(PDF);
    await k.page.getByLabel("Comments for Finance (optional)").fill("Paid at the office");
    await k.page.getByRole("button", { name: "Submit for Finance approval" }).click();
    await ok(k.page, /recorded and sent to Finance/);
    // Not counted until approved.
    const [sub] = await sql<{ submission_ref: string; status: string }>("select submission_ref, status from payment_submissions where reference = $1", [`CASH-${stamp}`]);
    expect(sub.status).toBe("PENDING");
    expect((await sql<{ n: number }>("select count(*)::int n from payments where reference = $1", [`CASH-${stamp}`]))[0].n).toBe(0);
    expect(await notes(null, "Payment submitted for approval")).toBeGreaterThanOrEqual(2); // Finance and Admin
    // The same reference can't be recorded twice.
    await k.page.goto(`/staff/record-payment?app=${appId}`);
    await k.page.getByLabel("Amount received").fill(rwf);
    await k.page.getByLabel("Date the client paid").fill(today());
    await k.page.getByLabel("Transaction reference or payment description").fill(`CASH-${stamp}`);
    await k.page.getByRole("button", { name: "Submit for Finance approval" }).click();
    await alert(k.page, "already waiting for approval");
    // A consultant can't open the approvals page.
    await k.page.goto("/staff/payment-approvals");
    await expect(k.page.getByRole("heading", { name: "Pending payment approvals" })).toHaveCount(0);
    await k.close();

    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/payment-approvals");
    const card = f.page.getByTestId("approval-card").and(f.page.locator(`[data-ref="${sub.submission_ref}"]`));
    await expect(card).toContainText(rwfText);
    await expect(card).toContainText("Paid at the office");
    await expect(card.getByTestId("approval-rwf")).toHaveText(rwfText);
    await card.getByRole("button", { name: "Approve payment" }).click();
    await ok(f.page, `${sub.submission_ref} approved`);
    const [p] = await sql<Record<string, string>>("select p.id, p.amount, p.original_amount, p.original_currency, p.rwf_amount from payments p where p.reference = $1", [`CASH-${stamp}`]);
    expect([p.original_amount, p.original_currency, p.rwf_amount, p.amount]).toEqual([`${rwf}.00`, "RWF", `${rwf}.00`, "100.00"]); // counted as 100 USD
    const je = await sql<{ n: number }>("select count(*)::int n from journal_entries where source_type = 'CLIENT_PAYMENT' and source_id = $1 and currency = 'RWF'", [p.id]);
    expect(je[0].n).toBe(1);
    expect(await notes("consultant@firstflight.test", "Payment approved")).toBeGreaterThanOrEqual(1);
    // Approving again is refused and posts nothing twice; the approved record can't be changed.
    await f.page.goto("/staff/payment-approvals?tab=approved");
    await expect(f.page.getByTestId("approval-card").and(f.page.locator(`[data-ref="${sub.submission_ref}"]`))).toContainText("Approved");
    await expect(sql("update payment_submissions set amount = 1 where submission_ref = $1", [sub.submission_ref])).rejects.toThrow(/cannot be changed/);
    await expect(sql("delete from payments where id = $1", [p.id])).rejects.toThrow(/cannot be deleted/);
    // A later instalment earns no further commission (unless Admin allows it).
    expect(await commissionsOf(appId)).toHaveLength(1);
    await f.close();
  });

  test("Stages 5 and 6: embassy submission and the decision complete the application", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    await k.page.goto(`/staff/applications/${appId}`);
    const vf = k.page.getByTestId("visa-flow");
    await vf.getByText("Record the embassy submission").click();
    await vf.getByLabel("Embassy or visa centre").fill("UK Visa Application Centre, Kigali");
    await vf.getByLabel("Submission reference (optional)").fill(`GWF${stamp}`);
    await vf.getByLabel("Receipt (optional)").setInputFiles(PDF);
    await vf.getByRole("button", { name: "Record the submission" }).click();
    await expect(k.page.getByTestId("visa-stage")).toHaveText("Submitted to the embassy");
    expect((await stageOf(appId)).visa_stage).toBe("EMBASSY");
    const c = await as(browser, who.email, who.password);
    await c.page.goto(`/portal/applications/${appId}`);
    await expect(c.page.getByTestId("visa-embassy")).toContainText(`GWF${stamp}`);
    await expect(c.page.getByTestId("visa-step-5").getByRole("link", { name: "Embassy submission receipt" })).toBeVisible();
    await k.page.reload();
    const d = k.page.getByTestId("visa-step-6");
    await d.getByLabel("Decision", { exact: true }).selectOption("Approved");
    await d.getByLabel("Official decision document (optional)").setInputFiles(PDF);
    await d.getByRole("button", { name: "Record the decision" }).click();
    await expect(k.page.getByTestId("visa-decision")).toContainText("Decision: Approved");
    const st = await stageOf(appId);
    expect([st.visa_stage, st.status]).toEqual(["DECISION", "COMPLETED"]);
    expect(await notes(who.email, "Visa decision: Approved")).toBe(1);
    await c.page.reload();
    await expect(c.page.getByTestId("visa-decision")).toContainText("Decision: Approved");
    expect(await commissionsOf(appId)).toHaveLength(1); // completion adds none
    await expect(c.page.getByTestId("visa-tracker").locator('[data-stage="DECISION"]')).toHaveAttribute("data-state", "Completed");
    await expect(c.page.getByTestId("visa-step-6").getByRole("link", { name: /Official decision/ })).toBeVisible();
    // Every step is in the audit history.
    const acts = (await sql<{ action: string }>("select action from activities where application_id = $1", [appId])).map((r) => r.action);
    for (const a of ["visa.form_issued", "visa.form_submitted", "visa.stage", "visa.appointment_scheduled", "visa.embassy_submitted", "visa.decision", "payment_entry.submitted", "payment_entry.approved", "document.rejected"]) expect(acts).toContain(a);
    await c.close(); await k.close();
  });

  test("Consultant payment entry: correction, rejection kept in history, historical rate, no self-approval", async ({ browser }) => {
    // A study client with a two-instalment USD schedule.
    const sc = { name: "Olive Uwimana", email: `olive-${stamp}@example.test`, phone: `+25079${String(stamp).slice(-7)}`, password: "Olive-Pass-2026!" };
    const r = await createClient(browser, sc, "MSc Data Science, University of Manitoba");
    const k = await as(browser, "consultant2@firstflight.test");
    await k.page.goto("/staff/available");
    await k.page.getByTestId("available-client").filter({ hasText: sc.name }).getByRole("button", { name: "Assign to myself" }).click();
    await ok(k.page, /is now assigned to you/);
    await k.page.goto(`/staff/applications/${r.id}`);
    await k.page.getByLabel("Stage", { exact: true }).selectOption("INITIAL_PAYMENT");
    await k.page.getByRole("button", { name: "Save progress" }).click();
    await ok(k.page, "moved to Initial invoice and payment");
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto(`/staff/applications/${r.id}`);
    await f.page.getByRole("button", { name: "Confirm schedule and issue the first invoice" }).click();
    await ok(f.page, /Invoiced now: INV-/);

    // The consultant searches for the client and records a USD payment made long ago (before any recorded rate).
    await k.page.goto(`/staff/record-payment?q=${encodeURIComponent(sc.email)}`);
    await k.page.getByTestId("client-result").filter({ hasText: sc.name }).getByRole("link", { name: "Record a payment" }).click();
    await expect(k.page.getByTestId("instalment-option")).toHaveCount(2);
    await k.page.getByLabel("Instalment 1: Application fee").check();
    await k.page.getByLabel("Amount received").fill("300");
    await k.page.getByLabel("Currency", { exact: true }).selectOption("USD");
    await k.page.getByLabel("Date the client paid").fill("2019-06-03");
    await k.page.getByLabel("Payment method").selectOption("BANK_TRANSFER");
    await k.page.getByLabel("Transaction reference or payment description").fill(`OLD-${stamp}`);
    await k.page.getByRole("button", { name: "Submit for Finance approval" }).click();
    await ok(k.page, /recorded and sent to Finance/);
    const [sub] = await sql<{ id: string; submission_ref: string }>("select id, submission_ref from payment_submissions where reference = $1", [`OLD-${stamp}`]);

    // Finance asks for evidence; the consultant corrects the amount and resubmits.
    await f.page.goto("/staff/payment-approvals");
    let card = f.page.getByTestId("approval-card").and(f.page.locator(`[data-ref="${sub.submission_ref}"]`));
    await card.getByText("Request a correction").click();
    await card.getByLabel("What to correct or add").fill("Attach the bank slip; the amount looks wrong");
    await card.getByRole("button", { name: "Send back for correction" }).click();
    await ok(f.page, "sent back to the consultant");
    expect(await notes("consultant2@firstflight.test", "Payment correction requested")).toBeGreaterThanOrEqual(1);
    await k.page.goto(`/staff/record-payment?edit=${sub.id}`);
    await expect(k.page.getByTestId("correction-note")).toContainText("Attach the bank slip");
    await k.page.getByLabel("Amount received").fill("450");
    await k.page.getByLabel(/Receipt or evidence/).setInputFiles(PDF);
    await k.page.getByRole("button", { name: "Correct and resubmit" }).click();
    await ok(k.page, "corrected and sent back to Finance");

    // No rate is recorded for 2019: Finance must enter one with its source; today's rate is never used.
    await f.page.reload();
    card = f.page.getByTestId("approval-card").and(f.page.locator(`[data-ref="${sub.submission_ref}"]`));
    await expect(card.getByTestId("approval-rate")).toContainText("No rate recorded");
    await expect(card).toContainText("amount 300.00 → 450.00");
    await card.getByRole("button", { name: "Approve payment" }).click();
    await alert(card, "today's rate is never used");
    await card.getByLabel(/USD rate on/).fill("1000");
    await card.getByRole("button", { name: "Approve payment" }).click();
    await alert(card, "Explain where the rate");
    await card.getByLabel(/Where an entered rate comes from/).fill("Bank statement of 3 June 2019");
    await card.getByRole("button", { name: "Approve payment" }).click();
    await ok(f.page, `${sub.submission_ref} approved`);
    const [p] = await sql<Record<string, string>>("select exchange_rate, rwf_amount, rate_note, amount from payments where reference = $1", [`OLD-${stamp}`]);
    expect([Number(p.exchange_rate), p.rwf_amount, p.amount]).toEqual([1000, "450000.00", "450.00"]);
    expect(p.rate_note).toContain("Bank statement of 3 June 2019");

    // A second entry is rejected: kept with its reason; the consultant can record a corrected one.
    await k.page.goto(`/staff/record-payment?app=${r.id}`);
    await k.page.getByLabel("Instalment 2: On admission").check();
    await k.page.getByLabel("Amount received").fill("50");
    await k.page.getByLabel("Currency", { exact: true }).selectOption("USD");
    await k.page.getByLabel("Date the client paid").fill(today());
    await k.page.getByLabel("Transaction reference or payment description").fill(`REJ-${stamp}`);
    await k.page.getByRole("button", { name: "Submit for Finance approval" }).click();
    await ok(k.page, /recorded and sent to Finance/);
    const [rej] = await sql<{ submission_ref: string }>("select submission_ref from payment_submissions where reference = $1", [`REJ-${stamp}`]);
    await f.page.goto("/staff/payment-approvals");
    card = f.page.getByTestId("approval-card").and(f.page.locator(`[data-ref="${rej.submission_ref}"]`));
    await card.getByText("Reject", { exact: true }).click();
    await card.getByLabel("Reason").fill("No such payment on the bank statement");
    await card.getByRole("button", { name: "Reject payment" }).click();
    await ok(f.page, "rejected");
    await k.page.goto("/staff/record-payment");
    await expect(k.page.locator(`[data-ref="${rej.submission_ref}"]`)).toContainText("No such payment on the bank statement");
    await expect(k.page.locator(`[data-ref="${rej.submission_ref}"]`).getByRole("link", { name: "Record a corrected payment" })).toBeVisible();
    expect((await sql<{ n: number }>("select count(*)::int n from payments where reference = $1", [`REJ-${stamp}`]))[0].n).toBe(0);

    // An administrator who records a payment can't approve it themselves.
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto(`/staff/record-payment?app=${r.id}`);
    await a.page.getByLabel("Instalment 2: On admission").check();
    await a.page.getByLabel("Amount received").fill("20");
    await a.page.getByLabel("Currency", { exact: true }).selectOption("USD");
    await a.page.getByLabel("Date the client paid").fill(today());
    await a.page.getByLabel("Transaction reference or payment description").fill(`ADM-${stamp}`);
    await a.page.getByRole("button", { name: "Submit for Finance approval" }).click();
    await ok(a.page, /recorded and sent to Finance/);
    const [adm] = await sql<{ submission_ref: string }>("select submission_ref from payment_submissions where reference = $1", [`ADM-${stamp}`]);
    await a.page.goto("/staff/payment-approvals");
    await expect(a.page.getByTestId("approval-card").and(a.page.locator(`[data-ref="${adm.submission_ref}"]`))).toContainText("You recorded this payment");
    // The client sees it as awaiting approval, not counted.
    const c = await as(browser, sc.email, sc.password);
    await c.page.goto(`/portal/applications/${r.id}`);
    await expect(c.page.getByTestId("consultant-entry").filter({ hasText: adm.submission_ref })).toContainText("not counted until approved");
    await expect(c.page.getByTestId("rwf-summary").getByTestId("rwf-paid")).toHaveText("450,000.00 RWF");
    await a.close(); await f.close(); await k.close(); await c.close();
  });
});

import fs from "node:fs";
import path from "node:path";
import { expect, test, type Browser } from "@playwright/test";
import { loginPath, notLogin } from "./portal";
import { sql } from "./db";

// Departmental email. The test server sends Finance and Admin mail to a local test mail server (FINANCE_SMTP_* /
// ADMIN_SMTP_*); the company sender stays unconfigured there, as in the other suites. When SMTP_SINK_DIR points at
// the test mail server's folder, the received messages themselves are checked too (From, Reply-To, login, files).
const PW = process.env.SEED_PASSWORD ?? "ChangeMe-2026!";
const stamp = Date.now();
const SINK = process.env.SMTP_SINK_DIR;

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
/** Messages the test mail server received with this subject: headers, body and who logged in to send them. */
function received(subject: string) {
  if (!SINK) return null;
  return fs.readdirSync(SINK).filter((f) => f.endsWith(".eml")).map((f) => {
    const raw = fs.readFileSync(path.join(SINK, f), "utf8");
    const meta = JSON.parse(fs.readFileSync(path.join(SINK, f.replace(/\.eml$/, ".json")), "utf8")) as { login: string; rcpt: string[] };
    const head = raw.slice(0, raw.indexOf("\r\n\r\n") > 0 ? raw.indexOf("\r\n\r\n") : raw.indexOf("\n\n")).replace(/\r?\n[ \t]+/g, " ");
    const h = (k: string) => head.match(new RegExp(`^${k}: (.*)$`, "mi"))?.[1] ?? "";
    const subj = h("Subject").replace(/=\?UTF-8\?Q\?(.*?)\?=/gi, (_, q: string) => Buffer.from(q.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (_m, x: string) => String.fromCharCode(parseInt(x, 16))), "latin1").toString("utf8")).replace(/\s+/g, " ");
    return { subject: subj, from: h("From"), replyTo: h("Reply-To"), raw, ...meta };
  }).filter((m) => m.subject.includes(subject));
}

test.describe.serial("departmental email: Finance and Administration", () => {
  test.describe.configure({ timeout: 150_000 });
  const subj = `Payment received ${stamp}`;
  let target = { name: "", email: "" };

  test("Finance writes to a chosen client from finance@, with that client's invoice and a file attached", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    await f.page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Client emails" }).click();
    await expect(f.page.getByTestId("sender-address")).toHaveText("finance@firstflightltd.com");
    // A client with an invoice (created by the finance and commission suites that run before this one).
    const [who] = await sql<{ name: string; email: string }>("select u.name, u.email from users u join applications a on a.client_id = u.id join invoices i on i.application_id = a.id where i.status not in ('VOID', 'DRAFT') order by u.email = 'client@firstflight.test' desc, i.created_at limit 1");
    expect(who, "no client has an invoice yet: run the whole suite").toBeTruthy();
    target = who;
    await f.page.getByLabel("Search clients").fill(who.email);
    await f.page.getByRole("button", { name: "Search" }).click();
    await f.page.getByTestId("client-matches").getByRole("link", { name: `Write to ${who.name}` }).click();
    await expect(f.page.getByTestId("client-email")).toHaveText(who.email); // taken from the client's record
    await f.page.getByLabel("Subject").fill(subj);
    await f.page.getByLabel("Message").fill("Dear {{client_name}},\n\nWe received your payment. Thank you.\n\nFinance Department");
    const invRow = f.page.locator("label").filter({ has: f.page.locator('input[name="invoice"]') }).first();
    const inv = invRow.locator('input[name="invoice"]');
    const invLabel = (await invRow.textContent())!;
    const invNumber = invLabel.match(/Invoice (\S+)/)![1];
    await inv.check();
    await f.page.getByLabel(/Other files/).setInputFiles({ name: "statement.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF") });
    await f.page.getByRole("button", { name: "Send email" }).click();
    await expect(f.page.getByRole("status").filter({ hasText: `Sent from finance@firstflightltd.com to ${target.email}` })).toBeVisible();

    const [row] = await sql<{ department: string; from_email: string; reply_to: string; status: string; body: string; client: string; sender: string; n: number; sent_at: Date | null }>(
      `select e.department, e.from_email, e.reply_to, e.status, e.body, c.email client, b.email sender, json_length(e.attachments) n, e.sent_at
       from email_log e join users c on c.id = e.client_id join users b on b.id = e.sent_by_id where e.subject = $1`, [subj]);
    expect(row).toMatchObject({ department: "FINANCE", from_email: "finance@firstflightltd.com", reply_to: "finance@firstflightltd.com", status: "SENT", client: target.email, sender: "finance@firstflight.test" });
    expect(Number(row.n)).toBe(2);
    expect(row.sent_at).not.toBeNull();
    expect(row.body).toContain(`Dear ${target.name},`);
    const hist = f.page.getByTestId("email-row").filter({ hasText: subj });
    await expect(hist.getByTestId("email-status")).toHaveText("Accepted by mail server");
    await expect(hist).toContainText("statement.pdf");
    const m = received(subj);
    if (m) {
      expect(m).toHaveLength(1);
      expect(m[0].from).toContain("finance@firstflightltd.com");
      expect(m[0].replyTo).toBe("finance@firstflightltd.com");
      expect(m[0].login).toBe("finance@firstflightltd.com"); // signed in as the Finance mailbox itself
      expect(m[0].rcpt).toEqual([target.email]);
      expect(m[0].raw).toContain(`filename=${invNumber}.pdf`);
      expect(m[0].raw).toContain("filename=statement.pdf");
    }
    await f.close();
  });

  test("a form submitted twice sends once; another client's invoice can't be attached", async ({ browser }) => {
    const f = await as(browser, "finance@firstflight.test");
    const [client] = await sql<{ id: string }>("select id from users where email = $1", [target.email]);
    await f.page.goto(`/staff/finance/emails?client=${client.id}`);
    const twice = `${subj} (twice)`;
    await f.page.getByLabel("Subject").fill(twice);
    await f.page.locator("form").filter({ has: f.page.getByLabel("Subject") }).evaluate((form: HTMLFormElement) => { form.requestSubmit(); form.requestSubmit(); });
    await expect(f.page.getByRole("status").or(f.page.getByRole("alert")).first()).toBeVisible();
    await expect.poll(async () => (await sql("select id from email_log where subject = $1", [twice])).length).toBe(1);
    await f.page.waitForTimeout(1500);
    expect((await sql("select id from email_log where subject = $1", [twice])).length).toBe(1);
    if (SINK) expect(received(twice)).toHaveLength(1);

    // Someone else's invoice, slipped into the form, is refused and nothing is sent.
    const [other] = await sql<{ id: string }>("select i.id from invoices i join applications a on a.id = i.application_id where a.client_id <> $1 and i.status <> 'VOID' limit 1", [client.id]);
    await f.page.reload();
    const foreign = `${subj} (foreign)`;
    await f.page.getByLabel("Subject").fill(foreign);
    await f.page.locator('input[name="invoice"]').first().evaluate((el: HTMLInputElement, id: string) => { el.value = id; el.checked = true; }, other.id);
    await f.page.getByRole("button", { name: "Send email" }).click();
    await expect(f.page.getByRole("alert").filter({ hasText: "isn't one of this client's" })).toBeVisible();
    expect((await sql("select id from email_log where subject = $1", [foreign])).length).toBe(0);
    await f.close();
  });

  test("Administration sends official mail from admin@; failures are recorded and can be retried", async ({ browser }) => {
    const a = await as(browser, "admin@firstflight.test");
    await a.page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: "Official email" }).click();
    await expect(a.page.getByTestId("sender-address")).toHaveText("admin@firstflightltd.com");
    const s1 = `Staff meeting ${stamp}`;
    await a.page.getByLabel("To (email address)").fill("finance@firstflight.test");
    await a.page.getByLabel("Subject").fill(s1);
    await a.page.getByRole("button", { name: "Send email" }).click();
    await expect(a.page.getByRole("status").filter({ hasText: "Sent from admin@firstflightltd.com" })).toBeVisible();
    const [r1] = await sql<{ department: string; from_email: string; reply_to: string; body: string; client_id: string | null }>("select department, from_email, reply_to, body, client_id from email_log where subject = $1", [s1]);
    expect(r1).toMatchObject({ department: "ADMIN", from_email: "admin@firstflightltd.com", reply_to: "admin@firstflightltd.com", client_id: null });
    expect(r1.body).toContain("Dear Olivier Kayitare,");
    if (SINK) { const m = received(s1); expect(m).toHaveLength(1); expect(m![0].login).toBe("admin@firstflightltd.com"); expect(m![0].replyTo).toBe("admin@firstflightltd.com"); }

    const s2 = `Bounce check ${stamp}`;
    await a.page.getByLabel("To (email address)").fill(`reject-${stamp}@example.test`);
    await a.page.getByLabel("Subject").fill(s2);
    await a.page.getByRole("button", { name: "Send email" }).click();
    await expect(a.page.getByRole("alert").filter({ hasText: "Not sent" })).toBeVisible();
    await a.page.reload();
    const row = a.page.getByTestId("email-row").filter({ hasText: s2 });
    await expect(row.getByTestId("email-status")).toHaveText("Failed");
    await expect(row).toContainText(/refused|550/);
    await row.getByRole("button", { name: "Try again" }).click();
    await expect(row.getByRole("alert").filter({ hasText: "Still not sent" })).toBeVisible();
    expect((await sql("select id from email_log where subject = $1", [s2])).length).toBe(1); // retried, not duplicated
    await a.close();
  });

  test("only Finance and administrators send Finance emails; only administrators send official mail", async ({ browser }) => {
    const k = await as(browser, "consultant@firstflight.test");
    for (const p of ["/staff/finance/emails", "/staff/admin-email"]) { await k.page.goto(p); await expect(k.page).toHaveURL(/\/forbidden/); }
    await k.close();
    const f = await as(browser, "finance@firstflight.test");
    await f.page.goto("/staff/admin-email");
    await expect(f.page).toHaveURL(/\/forbidden/);
    await f.close();
    const a = await as(browser, "admin@firstflight.test");
    await a.page.goto("/staff/finance/emails");
    await expect(a.page.getByTestId("email-row").filter({ hasText: new RegExp(`${subj}(?! \\()`) })).toHaveCount(1); // administrators see Finance's history
    await a.close();
  });

  test("ordinary automated emails keep the company sender", async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const email = `dept-check-${stamp}@example.test`;
    await page.goto("/register");
    await page.getByLabel("Full name").fill("Dept Check");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Phone").fill(`+25079${String(stamp).slice(-7)}`);
    await page.getByLabel("Create Password").fill("Dept-Check-Pass-2026");
    await page.getByLabel("Confirm Password").fill("Dept-Check-Pass-2026");
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/portal/);
    await expect.poll(async () => (await sql<{ department: string }>("select department from email_log where to_email = $1", [email]))[0]?.department, { timeout: 15_000 }).toBe("GENERAL");
    if (SINK) expect(received("Welcome to FIRST FLIGHT LTD")!.filter((m) => m.rcpt.includes(email))).toHaveLength(0); // not sent through Finance or Admin
    await ctx.close();
  });
});

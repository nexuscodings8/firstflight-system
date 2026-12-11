// Clears all client data before the company starts using the system for real: client accounts, applications and
// everything attached to them, all finance transactions (invoices, payments, refunds, loans, commissions, expenses,
// adjustments, reconciliations and the accounting entries), enquiries, notifications, the email log and the
// activity log. Reference numbers start again at 0001.
//
// KEPT: every staff account (with ID cards and permissions), settings, the chart of accounts, currencies and
// exchange rates, fee rules, contract templates, visa forms and guidance, and all website content and catalogue.
//
// Without arguments it only COUNTS what would be removed (nothing changes). To really delete:
//   npm run db:clear-clients -- --confirm "DELETE ALL CLIENTS"
// Back up the database first: this can't be undone.
import { unlink } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type mysql from "mysql2/promise";
import { createPool } from "../src/db/connect";

const PHRASE = "DELETE ALL CLIENTS";

// Emptied completely, in this order (records that point to others go first).
const CLEARED = [
  "reconciliations", "accounting_adjustments", "journal_lines", "journal_entries",
  "commission_allocations", "commission_payments", "commissions",
  "refund_requests", "amendment_requests", "payment_submissions", "loan_requests", "historical_payments", "payments", "invoices", "expenses",
  "contracts", "documents", "checklist_items", "case_files", "visa_form_responses", "visa_estimates", "visa_cases",
  "appointments", "assignment_requests", "assignment_history", "application_updates",
  "messages", "conversation_members", "conversations", "notifications", "applications",
  "enquiries", "email_log", "activities", "counters",
];
// Database rules that normally forbid deleting money and accounting records. They are switched off only while
// this script runs and are always put back (same definitions as drizzle-mysql/0001_rules.sql).
const GUARDS: Record<string, string> = {
  journal_lines_no_delete: "CREATE TRIGGER IF NOT EXISTS journal_lines_no_delete BEFORE DELETE ON journal_lines FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journal records cannot be changed or deleted; record a reversal or an adjustment'",
  journal_entries_no_delete: "CREATE TRIGGER IF NOT EXISTS journal_entries_no_delete BEFORE DELETE ON journal_entries FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Posted journal records cannot be changed or deleted; record a reversal or an adjustment'",
  payments_keep: "CREATE TRIGGER IF NOT EXISTS payments_keep BEFORE DELETE ON payments FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An approved payment cannot be deleted; record a reversal or an adjustment instead'",
  payment_submissions_approved_del: "CREATE TRIGGER IF NOT EXISTS payment_submissions_approved_del BEFORE DELETE ON payment_submissions FOR EACH ROW BEGIN IF OLD.status = 'APPROVED' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'An approved payment submission cannot be deleted'; END IF; END",
};
const KEY_RE = /^\d{4}\/[a-f0-9]{32}\.(pdf|jpg|png|docx?)$/;

type Row = Record<string, unknown>;
const q = async (c: mysql.PoolConnection, sql: string, args: unknown[] = []) => (await c.query(sql, args))[0] as Row[];

/** Stored file keys in the given tables (any *_key column, plus the files of visa form answers). */
async function fileKeys(c: mysql.PoolConnection, tables: string[], where: Record<string, string> = {}) {
  const cols = await q(c, "select table_name t, column_name c from information_schema.columns where table_schema = database() and table_name in (?) and column_name like '%\\_key' and data_type in ('varchar','text','longtext')", [tables]);
  const keys = new Set<string>();
  for (const { t, c: col } of cols as { t: string; c: string }[]) {
    for (const r of await q(c, `select \`${col}\` k from \`${t}\` where \`${col}\` is not null ${where[t] ?? ""}`)) if (typeof r.k === "string" && KEY_RE.test(r.k)) keys.add(r.k);
  }
  if (tables.includes("visa_form_responses")) {
    for (const r of await q(c, "select files from visa_form_responses where files is not null")) {
      const f = (typeof r.files === "string" ? JSON.parse(r.files) : r.files) as Record<string, { key?: string }> | null;
      for (const v of Object.values(f ?? {})) if (v?.key && KEY_RE.test(v.key)) keys.add(v.key);
    }
  }
  return keys;
}

async function removeFile(key: string) {
  try {
    if (process.env.S3_BUCKET) {
      const s3 = new S3Client({ region: process.env.S3_REGION || "auto", endpoint: process.env.S3_ENDPOINT || undefined, forcePathStyle: !!process.env.S3_ENDPOINT, credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID || "", secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || "" } });
      await s3.send(new DeleteObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }));
    } else await unlink(path.join(path.resolve(process.env.UPLOAD_DIR || "./storage/uploads"), key));
    return true;
  } catch { return false; }
}

async function main() {
  const i = process.argv.indexOf("--confirm");
  const really = i > 0 && process.argv[i + 1] === PHRASE;
  if (i > 0 && !really) throw new Error(`To delete, the confirmation must be exactly: --confirm "${PHRASE}"`);
  const pool = createPool();
  const c = await pool.getConnection();
  try {
    const [db] = await q(c, "select database() d");
    const [{ clients }] = await q(c, "select count(*) clients from users where role = 'CLIENT'");
    const staff = await q(c, "select role, count(*) n from users where role <> 'CLIENT' group by role order by role");
    console.log(`Database: ${db.d}\n\nClient accounts to delete: ${clients}`);
    console.log(`Staff accounts kept: ${staff.map((r) => `${r.n} ${String(r.role).toLowerCase()}`).join(", ") || "none"}`);
    console.log("\nRecords to delete:");
    for (const t of CLEARED) {
      const [{ n }] = await q(c, `select count(*) n from \`${t}\``);
      if (Number(n)) console.log(`  ${t.padEnd(24)} ${n}`);
    }
    // Files used only by what is being cleared (a file still used by kept records, such as an official visa form
    // template or a staff photo, is never touched).
    const gone = await fileKeys(c, [...CLEARED, "users"], { users: "and role = 'CLIENT'" });
    const tables = (await q(c, "select table_name t from information_schema.tables where table_schema = database() and table_type = 'BASE TABLE'")).map((r) => String(r.t));
    const kept = await fileKeys(c, tables.filter((t) => !CLEARED.includes(t)), { users: "and role <> 'CLIENT'" });
    const files = [...gone].filter((k) => !kept.has(k));
    console.log(`  ${"stored files".padEnd(24)} ${files.length}`);
    if (!really) { console.log(`\nNothing was changed (count only). To delete, run with --confirm "${PHRASE}" after a backup.`); return; }

    console.log("\nDeleting…");
    for (const name of Object.keys(GUARDS)) await c.query(`DROP TRIGGER IF EXISTS \`${name}\``);
    try {
      await c.beginTransaction();
      for (const t of CLEARED) {
        if (t === "messages") await c.query("update messages set parent_id = null");
        await c.query(`delete from \`${t}\``);
      }
      await c.query("update account_tokens set created_by_id = null where created_by_id in (select id from users where role = 'CLIENT')");
      await c.query("delete from users where role = 'CLIENT'"); // their sessions and sign-in links go with them
      await c.query("insert into activities (id, action, entity_type, entity_id, summary) values (uuid(), 'system.clients_cleared', 'system', 'all', ?)", [`All client data cleared before go-live: ${clients} client accounts with their applications, finance and history`]);
      await c.commit();
    } catch (e) {
      await c.rollback();
      throw new Error(`Nothing was deleted (the change was cancelled): ${(e as Error).message}`);
    } finally {
      for (const sql of Object.values(GUARDS)) await c.query(sql); // always restore the protections
    }
    let removed = 0;
    for (const k of files) if (await removeFile(k)) removed++;
    const [{ n: left }] = await q(c, "select count(*) n from users where role = 'CLIENT'");
    const [{ n: guards }] = await q(c, "select count(*) n from information_schema.triggers where trigger_schema = database() and trigger_name in (?)", [Object.keys(GUARDS)]);
    console.log(`Done. Client accounts left: ${left}. Files removed: ${removed} of ${files.length}. Finance protections in place: ${guards} of ${Object.keys(GUARDS).length}.`);
  } finally {
    c.release();
    await pool.end();
  }
}
main().catch((e) => { console.error(`clear-clients: ${e.message}`); process.exit(1); });

// Copies every record from the PostgreSQL database to the MariaDB database, keeping ids, timestamps, exact
// amounts, JSON and relationships. Three steps, so it can run where each database is reachable:
//
//   export   PostgreSQL → a file           PG_DATABASE_URL=postgres://…  npx tsx scripts/pg-to-mariadb.ts export ff-export.jsonl.gz
//   import   the file → MariaDB (empty)    DATABASE_URL=mysql://…        npx tsx scripts/pg-to-mariadb.ts import ff-export.jsonl.gz
//   verify   the file ↔ MariaDB            DATABASE_URL=mysql://…        npx tsx scripts/pg-to-mariadb.ts verify ff-export.jsonl.gz
//   reset    empties a MariaDB database that only holds test sign-ups, so the import can run:
//            npx tsx scripts/pg-to-mariadb.ts reset <database name>   (refused if it has applications,
//            payments, invoices or journal entries; tables, rules and migrations are kept)
//
// The PostgreSQL database is only read, never changed. Import refuses a MariaDB database that already has users.
// The export file holds every record (including password hashes and client documents' details): keep it private
// and delete it once the import is verified.
import fs from "node:fs";
import readline from "node:readline";
import zlib from "node:zlib";
import mysql from "mysql2/promise";
import { getTableColumns, is, Table } from "drizzle-orm";
import { MySqlJson } from "drizzle-orm/mysql-core";
import * as schema from "../src/db/schema";

const SKIP = new Set(["__drizzle_migrations", "app_locks"]);
type Row = Record<string, unknown>;
const [mode, file] = process.argv.slice(2);

async function pgClient() {
  const { Client } = await import("pg");
  const url = process.env.PG_DATABASE_URL;
  if (!url) throw new Error("Set PG_DATABASE_URL to the PostgreSQL connection string.");
  const c = new Client({ connectionString: url, ssl: /render\.com|sslmode=require/.test(url) ? { rejectUnauthorized: false } : undefined });
  await c.connect();
  return c;
}
async function myConn() {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the MariaDB connection string.");
  const c = await mysql.createConnection({ uri: process.env.DATABASE_URL, timezone: "Z", supportBigNumbers: true, bigNumberStrings: true, multipleStatements: false });
  await c.query("SET time_zone = '+00:00'");
  return c;
}
async function myColumns(c: mysql.Connection) {
  const [rows] = (await c.query("select table_name t, column_name c, data_type d, extra e from information_schema.columns where table_schema = database() order by table_name, ordinal_position")) as unknown as [{ t: string; c: string; d: string; e: string }[]];
  const out = new Map<string, Map<string, string>>();
  for (const r of rows) {
    if (SKIP.has(r.t) || /GENERATED/i.test(r.e)) continue; // generated columns are computed by MariaDB
    (out.get(r.t) ?? out.set(r.t, new Map()).get(r.t)!).set(r.c, r.d);
  }
  return out;
}

// ---------- export ----------
async function exportPg() {
  const pg = await pgClient();
  const { rows: tables } = await pg.query<{ t: string }>("select table_name t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name");
  const gz = zlib.createGzip();
  const out = fs.createWriteStream(file);
  gz.pipe(out);
  const counts: Record<string, number> = {};
  for (const { t } of tables) {
    if (SKIP.has(t)) continue;
    const { rows } = await pg.query(`select * from "${t}"`);
    counts[t] = rows.length;
    for (const r of rows) gz.write(JSON.stringify({ t, r }) + "\n");
  }
  const { rows: seq } = await pg.query("select last_value from employee_number_seq").catch(() => ({ rows: [{ last_value: 0 }] }));
  gz.write(JSON.stringify({ meta: { counts, employeeSeq: Number(seq[0]?.last_value ?? 0), exportedAt: new Date().toISOString() } }) + "\n");
  gz.end();
  await new Promise<void>((r) => out.on("finish", () => r()));
  await pg.end();
  console.log(`Exported ${Object.values(counts).reduce((a, b) => a + b, 0)} records from ${Object.keys(counts).length} tables to ${file}.`);
}

async function* readExport(): AsyncGenerator<{ t?: string; r?: Row; meta?: { counts: Record<string, number>; employeeSeq: number; exportedAt: string } }> {
  const rl = readline.createInterface({ input: fs.createReadStream(file).pipe(zlib.createGunzip()), crlfDelay: Infinity });
  for await (const line of rl) if (line.trim()) yield JSON.parse(line);
}
// JSON columns (MariaDB stores JSON as LONGTEXT, so they are known from the schema): table.column.
const JSON_COLS = new Set<string>();
for (const t of Object.values(schema)) {
  if (!is(t, Table)) continue;
  const name = (t as unknown as Record<symbol, string>)[Symbol.for("drizzle:Name")];
  for (const c of Object.values(getTableColumns(t))) if (is(c, MySqlJson)) JSON_COLS.add(`${name}.${c.name}`);
}
// A value from the export, as MariaDB stores it for that column.
function toMy(v: unknown, type: string, key: string): unknown {
  if (v === null || v === undefined) return null;
  if (JSON_COLS.has(key)) return JSON.stringify(v);
  if (type === "datetime" || type === "timestamp") return new Date(v as string);
  if (typeof v === "object") return JSON.stringify(v);
  return v;
}

// ---------- import ----------
async function importMy() {
  const c = await myConn();
  const [[{ n }]] = (await c.query("select count(*) n from users")) as unknown as [{ n: string }[]];
  if (Number(n) > 0) throw new Error(`The MariaDB database already has ${n} users. Import only into a newly migrated, empty database.`);
  const cols = await myColumns(c);
  await c.query("SET FOREIGN_KEY_CHECKS = 0");
  // Tables the migrations pre-fill (chart of accounts, currencies) are replaced by the exported rows, which carry
  // the ids that journal lines and rates point to. Employee cards created by the users trigger during import are
  // replaced by the exported cards too.
  for (const t of ["ledger_accounts", "currencies", "employee_cards"]) await c.query(`DELETE FROM \`${t}\``);
  let meta: { counts: Record<string, number>; employeeSeq: number } | undefined;
  const batch = new Map<string, Row[]>();
  const done: Record<string, number> = {};
  const flush = async (t: string) => {
    const rows = batch.get(t);
    if (!rows?.length) return;
    const tc = cols.get(t);
    if (!tc) throw new Error(`Table ${t} exists in PostgreSQL but not in MariaDB: run the migrations first.`);
    const names = Object.keys(rows[0]);
    const missing = names.filter((x) => !tc.has(x));
    if (missing.length) throw new Error(`Columns missing in MariaDB table ${t}: ${missing.join(", ")}`);
    const values = rows.map((r) => names.map((x) => toMy(r[x], tc.get(x)!, `${t}.${x}`)));
    if (t === "employee_cards") await c.query("DELETE FROM employee_cards WHERE user_id IN (?)", [rows.map((r) => r.user_id)]);
    await c.query(`INSERT INTO \`${t}\` (${names.map((x) => `\`${x}\``).join(", ")}) VALUES ?`, [values]);
    done[t] = (done[t] ?? 0) + rows.length;
    batch.set(t, []);
  };
  for await (const x of readExport()) {
    if (x.meta) { meta = x.meta; continue; }
    const list = batch.get(x.t!) ?? batch.set(x.t!, []).get(x.t!)!;
    list.push(x.r!);
    if (list.length >= 200) await flush(x.t!);
  }
  for (const t of batch.keys()) await flush(t);
  await c.query("SET FOREIGN_KEY_CHECKS = 1");
  if (meta?.employeeSeq) await c.query(`SELECT SETVAL(employee_number_seq, ${Math.floor(meta.employeeSeq)})`);
  await c.end();
  console.log(`Imported ${Object.values(done).reduce((a, b) => a + b, 0)} records into ${Object.keys(done).length} tables.`);
}

// ---------- verify ----------
async function verify() {
  const c = await myConn();
  const cols = await myColumns(c);
  const expected: Record<string, number> = {};
  const sums = new Map<string, number>(); // table.column → total (cents), decimal columns
  const ids = new Map<string, Set<string>>();
  for await (const x of readExport()) {
    if (x.meta) { Object.assign(expected, x.meta.counts); continue; }
    const tc = cols.get(x.t!);
    if (!tc) continue;
    for (const [k, v] of Object.entries(x.r!)) {
      if (tc.get(k) === "decimal" && v !== null) sums.set(`${x.t}.${k}`, (sums.get(`${x.t}.${k}`) ?? 0) + Math.round(Number(v) * 1e6));
    }
    if (x.r!.id !== undefined) (ids.get(x.t!) ?? ids.set(x.t!, new Set()).get(x.t!)!).add(String(x.r!.id));
  }
  let problems = 0;
  console.log("Table                          PostgreSQL   MariaDB");
  for (const [t, n] of Object.entries(expected).sort()) {
    const [[r]] = (await c.query(`select count(*) n from \`${t}\``)) as unknown as [{ n: string }[]];
    const ok = Number(r.n) === n;
    if (!ok) problems++;
    console.log(`${t.padEnd(30)} ${String(n).padStart(10)} ${String(r.n).padStart(9)} ${ok ? "" : "  ✗ MISMATCH"}`);
  }
  // Every record id present.
  for (const [t, set] of ids) {
    const [rows] = (await c.query(`select id from \`${t}\``)) as unknown as [{ id: string }[]];
    const have = new Set(rows.map((r) => r.id));
    const lost = [...set].filter((i) => !have.has(i));
    if (lost.length) { problems++; console.log(`✗ ${t}: ${lost.length} ids missing (e.g. ${lost[0]})`); }
  }
  // Money and other decimal totals, column by column.
  let checked = 0;
  for (const [key, total] of sums) {
    const [t, col] = key.split(".");
    const [[r]] = (await c.query(`select coalesce(sum(\`${col}\`), 0) s from \`${t}\``)) as unknown as [{ s: string }[]];
    checked++;
    if (Math.round(Number(r.s) * 1e6) !== total) { problems++; console.log(`✗ total ${key}: PostgreSQL ${total / 1e6}, MariaDB ${r.s}`); }
  }
  // Relationships: no row points to a record that doesn't exist.
  const [fks] = (await c.query(`select table_name t, column_name c, referenced_table_name rt, referenced_column_name rc from information_schema.key_column_usage
    where table_schema = database() and referenced_table_name is not null`)) as unknown as [{ t: string; c: string; rt: string; rc: string }[]];
  for (const f of fks) {
    const [[r]] = (await c.query(`select count(*) n from \`${f.t}\` x left join \`${f.rt}\` y on y.\`${f.rc}\` = x.\`${f.c}\` where x.\`${f.c}\` is not null and y.\`${f.rc}\` is null`)) as unknown as [{ n: string }[]];
    if (Number(r.n)) { problems++; console.log(`✗ ${f.t}.${f.c} → ${f.rt}: ${r.n} broken links`); }
  }
  // Books: every journal entry balances.
  const [[u]] = (await c.query("select count(*) n from (select entry_id from journal_lines group by entry_id having sum(debit) <> sum(credit)) x")) as unknown as [{ n: string }[]];
  if (Number(u.n)) { problems++; console.log(`✗ ${u.n} unbalanced journal entries`); }
  await c.end();
  console.log(`\nChecked ${Object.keys(expected).length} tables, ${checked} money/decimal totals and ${fks.length} relationships: ${problems ? `${problems} PROBLEM(S)` : "everything matches"}.`);
  if (problems) process.exitCode = 1;
}

// ---------- reset (empty a database that only has test sign-ups) ----------
async function reset() {
  const c = await myConn();
  const [[{ d }]] = (await c.query("select database() d")) as unknown as [{ d: string }[]];
  if (file !== d) throw new Error(`Type the database name to confirm: reset ${d}`);
  for (const t of ["applications", "payments", "invoices", "journal_entries", "commissions", "expenses"]) {
    const [[{ n }]] = (await c.query(`select count(*) n from \`${t}\``)) as unknown as [{ n: string }[]];
    if (Number(n) > 0) throw new Error(`Refused: ${t} has ${n} records. This database holds real data and is not emptied.`);
  }
  const [[{ n: users }]] = (await c.query("select count(*) n from users")) as unknown as [{ n: string }[]];
  if (Number(users) > 5) throw new Error(`Refused: ${users} user accounts. This database is not emptied.`);
  // Only real tables (not the employee-number sequence, not the migration history).
  const [tables] = (await c.query("select table_name t from information_schema.tables where table_schema = database() and table_type = 'BASE TABLE' and table_name <> '__drizzle_migrations'")) as unknown as [{ t: string }[]];
  await c.query("SET FOREIGN_KEY_CHECKS = 0");
  for (const { t } of tables) await c.query(`TRUNCATE TABLE \`${t}\``);
  await c.query("SET FOREIGN_KEY_CHECKS = 1");
  await c.query("SELECT SETVAL(employee_number_seq, 0)").catch(() => {});
  await c.end();
  console.log(`Emptied ${tables.length} tables in ${d} (${users} test account(s) removed). Tables and rules are kept: run the import now.`);
}

const run = { export: exportPg, import: importMy, verify, reset }[mode as "export"];
if (!run || !file) { console.error("Usage: pg-to-mariadb.ts export|import|verify <file.jsonl.gz> | reset <database name>"); process.exit(1); }
run().catch((e) => { console.error(`${mode} failed: ${e.message}`); process.exit(1); });

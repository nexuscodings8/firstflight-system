// Checks that the database named in DATABASE_URL is reachable before migrating. On DirectAdmin/cPanel the
// database and its user are created in the control panel (MySQL Management), so this only verifies access.
import mysql from "mysql2/promise";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (mysql://user:password@host:3306/database).");
  const c = await mysql.createConnection({ uri: url });
  const [[v]] = (await c.query("select version() as v, database() as d")) as unknown as [{ v: string; d: string }[]];
  await c.end();
  console.log(`Database "${v.d}" is ready (${v.v}).`);
}
main().catch((e) => { console.error(`ensure-database failed: ${e.message}`); process.exit(1); });

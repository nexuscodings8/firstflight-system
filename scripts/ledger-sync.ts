// Posts every verified financial event that isn't in the books yet (payments, refund payouts, commission
// payments, expenses, approved adjustments). Idempotent: safe to run on every deploy.
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../src/db/schema";
import { syncAll } from "../src/lib/accounting/post";

async function main() {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema });
  const n = await db.transaction((tx) => syncAll(tx));
  console.log(n ? `Posted ${n} journal entr${n === 1 ? "y" : "ies"} for earlier verified transactions.` : "Books are up to date: nothing to post.");
  await pool.end();
}
main().catch((e) => { console.error(`ledger-sync failed: ${e.message}`); process.exit(1); });

// Named counters (references like FF-SA-2026-0001, journal and invoice numbers). No "server-only": build scripts use it too.
import { sql, type SQL } from "drizzle-orm";

type Ex = { execute: (q: SQL) => Promise<unknown>; transaction: (fn: (t: Ex) => Promise<number>) => Promise<number> };

/** Atomically increments the counter and returns its new value (row-locked inside a transaction). */
export async function nextCounter(x: unknown, key: string): Promise<number> {
  const ex = x as Ex & { rollback?: unknown };
  const run = async (t: Ex) => {
    await t.execute(sql`insert into counters (\`key\`, value) values (${key}, 0) on duplicate key update value = value`);
    await t.execute(sql`update counters set value = value + 1 where \`key\` = ${key}`);
    const [rows] = (await t.execute(sql`select value from counters where \`key\` = ${key}`)) as [{ value: number }[]];
    return Number(rows[0].value);
  };
  return "rollback" in ex ? run(ex) : ex.transaction(run);
}

/** Holds a named lock until the transaction ends (PostgreSQL pg_advisory_xact_lock). */
export async function txLock(tx: unknown, name: string) {
  const t = tx as Ex;
  await t.execute(sql`insert into app_locks (name) values (${name}) on duplicate key update name = name`);
  await t.execute(sql`select name from app_locks where name = ${name} for update`);
}

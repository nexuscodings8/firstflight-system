// Direct database checks for the browser tests (MariaDB). Placeholders $1, $2… (as the tests were written) are
// mapped to MariaDB's ?, and a few PostgreSQL spellings are translated so assertions read the same.
import fs from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";

export function dbUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const line = fs.readFileSync(path.join(__dirname, "../../.env"), "utf8").split("\n").find((l) => l.startsWith("DATABASE_URL="));
  return line!.slice("DATABASE_URL=".length).replace(/^"|"$/g, "");
}

function translate(q: string, params: unknown[]) {
  const args: unknown[] = [];
  let text = q.replace(/\$(\d+)/g, (_, n) => { args.push(params[Number(n) - 1]); return "?"; });
  text = text
    .replace(/::(int|text|numeric)\b/g, "")
    .replace(/interval '(\d+) (minute|day|hour|second)s?'/g, "interval $1 $2")
    .replace(/gen_random_uuid\(\)/g, "uuid()")
    .replace(/= any\(\?\)/g, "in (?)") // an array parameter expands to a list
    .replace(/([\w.]+)->>'(\w+)'/g, "json_unquote(json_extract($1, '$.$2'))"); // MariaDB has no ->>
  return { text, args };
}

export async function sql<T = Record<string, unknown>>(q: string, params: unknown[] = []): Promise<T[]> {
  const c = await mysql.createConnection({
    uri: dbUrl(), timezone: "Z", supportBigNumbers: true,
    // Booleans come back as true/false (as from PostgreSQL), not 1/0.
    typeCast: (field, next) => (field.type === "TINY" && field.length === 1 ? (v => (v === null ? null : v === "1"))(field.string()) : next()),
  });
  try {
    await c.query("SET time_zone = '+00:00'");
    const { text, args } = translate(q, params);
    const [rows] = await c.query(text, args);
    return (Array.isArray(rows) ? rows : []) as T[];
  } finally { await c.end(); }
}

// Records page failures in the activity log ("Page error: …"), so a failure seen by someone on the live site can be
// found and fixed afterwards. Uses its own small database connection: it must work even when called outside a
// request (Next's onRequestError hook) and must never break anything itself.
import type mysql from "mysql2/promise";
import { createPool } from "@/db/connect";

let pool: mysql.Pool | null = null;
const recent = new Map<string, number>(); // the same failure is recorded at most once a minute per server process

export async function recordPageError(x: { where: "server" | "browser"; path: string; message: string; digest?: string; extra?: string }) {
  try {
    const path = x.path.replace(/([?&]token=)[^&]+/g, "$1[removed]").slice(0, 300);
    const msg = x.message.replace(/\s+/g, " ").slice(0, 600);
    const key = `${x.where}|${path.split("?")[0]}|${msg}`;
    const now = Date.now();
    if ((recent.get(key) ?? 0) > now - 60_000) return;
    recent.set(key, now);
    if (recent.size > 200) recent.clear();
    console.error(`[page-error] ${x.where} ${path}: ${msg}${x.digest ? ` (digest ${x.digest})` : ""}`);
    pool ??= createPool(undefined, 2);
    await pool.query("insert into activities (id, action, entity_type, entity_id, summary) values (uuid(), 'system.page_error', 'page', ?, ?)",
      [path.split("?")[0].slice(0, 255), `Page error (${x.where === "server" ? "on the server" : "in the browser"}) on ${path}: ${msg}${x.digest ? ` [digest ${x.digest}]` : ""}${x.extra ? ` ${x.extra.slice(0, 200)}` : ""}`]);
  } catch { /* recording must never fail the request */ }
}

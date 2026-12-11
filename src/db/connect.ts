// Opens the MariaDB/MySQL database (DATABASE_URL = mysql://user:password@host:3306/database). Used by the app
// (src/db/index.ts) and by the scripts. Every connection works in UTC, like the application.
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema";
import { withRelationalQueries } from "./rq";
import "./mariadb-compat";

export function createPool(url = process.env.DATABASE_URL, connectionLimit = 10) {
  if (!url) throw new Error("DATABASE_URL is not set.");
  // TCP keep-alive: a connection the network or the database dropped while the site was quiet is noticed, instead
  // of failing the first page loaded afterwards.
  const pool = mysql.createPool({ uri: url, connectionLimit, timezone: "Z", charset: "utf8mb4", supportBigNumbers: true, dateStrings: false, enableKeepAlive: true, keepAliveInitialDelay: 10_000 });
  pool.on("connection", (c) => { c.query("SET time_zone = '+00:00'"); });
  return pool;
}
export function connect(pool: mysql.Pool) {
  return withRelationalQueries(drizzle(pool, { schema, mode: "default" }), schema);
}
export { schema };

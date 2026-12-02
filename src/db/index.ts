import "server-only";
import type mysql from "mysql2/promise";
import { connect, createPool, schema } from "./connect";

// One pool per server process (reused across hot reloads in development).
const g = globalThis as unknown as { ffPool?: mysql.Pool };
const pool = g.ffPool ?? createPool();
if (process.env.NODE_ENV !== "production") g.ffPool = pool;

export const db = connect(pool);
export type DB = typeof db;
export { schema };

import fs from "node:fs";
import { defineConfig } from "drizzle-kit";

// On the hosting server the settings live in .env (private, not in Git).
if (!process.env.DATABASE_URL && fs.existsSync(".env")) process.loadEnvFile(".env");

// MariaDB / MySQL. The earlier PostgreSQL migration history stays in ./drizzle for reference and rollback.
export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle-mysql",
  dialect: "mysql",
  dbCredentials: { url: process.env.DATABASE_URL! },
});

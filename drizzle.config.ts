import { existsSync } from "node:fs";

import { defineConfig } from "drizzle-kit";

// drizzle-kit runs as a plain Node process: Next.js has not loaded the .env
// files, and src/env.ts cannot be imported because `server-only` throws outside
// a React Server environment. loadEnvFile never overrides variables that are
// already set, so values injected by Vercel or CI win, then .env.local, then .env.
for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) {
    process.loadEnvFile(file);
  }
}

const nonEmpty = (value: string | undefined): string | undefined =>
  value !== undefined && value.trim() !== "" ? value.trim() : undefined;

// DDL should use the direct (unpooled) endpoint: PgBouncer in transaction mode
// cannot hold the session-level advisory lock drizzle-kit takes while it
// applies migrations. Neon's Vercel integration injects both variables on every
// Preview branch; a local database only needs DATABASE_URL.
const url = nonEmpty(process.env.DATABASE_URL_UNPOOLED) ?? nonEmpty(process.env.DATABASE_URL);

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  // `generate` only diffs the schema files and needs no database, so the
  // credentials are attached only when a URL exists; `migrate`, `push` and
  // `studio` fail with drizzle-kit's own explicit error when it is absent.
  ...(url !== undefined ? { dbCredentials: { url } } : {}),
  strict: true,
  verbose: true,
});

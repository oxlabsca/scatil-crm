import "server-only";

import { neon, neonConfig, Pool } from "@neondatabase/serverless";
import type { ExtractTablesWithRelations } from "drizzle-orm";
import { drizzle as drizzleHttp } from "drizzle-orm/neon-http";
import { drizzle as drizzleWebSocket } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import ws from "ws";

import { env } from "@/env";

import * as schema from "./schema";

// Neon's Pool speaks the Postgres wire protocol over a WebSocket. Node 22+ and
// edge runtimes ship a global WebSocket; older Node runtimes do not, and the
// driver would fail on the first transaction without this constructor.
if (typeof WebSocket === "undefined") {
  neonConfig.webSocketConstructor = ws;
}

/**
 * Stateless HTTP client for reads and single-statement writes.
 *
 * `neon()` holds no socket: every query is one HTTPS round trip, so a
 * module-level instance is safe on serverless and survives instance reuse
 * without pinning a Postgres connection. It cannot run interactive
 * transactions; use `withTransaction` when later statements depend on the
 * result of earlier ones.
 */
export const db = drizzleHttp({ client: neon(env.DATABASE_URL), schema });

export type DbClient = typeof db;

type TransactionalDb = ReturnType<typeof drizzleWebSocket<typeof schema, Pool>>;

/** The handle passed to a `withTransaction` callback. */
export type DbTransaction = Parameters<Parameters<TransactionalDb["transaction"]>[0]>[0];

/**
 * Accepted by every repository function so the same query code runs on the
 * HTTP client or inside an open transaction. Both `DbClient` and
 * `DbTransaction` are assignable to it.
 *
 * It is their common base type and not the literal union
 * `DbClient | DbTransaction`: TypeScript cannot resolve overloaded methods
 * through a union of two differently parameterised drizzle classes, so
 * `executor.update(...).returning({ id })` fails to compile on the union while
 * it type-checks, with full row inference, on the shared base.
 */
export type DbExecutor = PgDatabase<
  PgQueryResultHKT,
  typeof schema,
  ExtractTablesWithRelations<typeof schema>
>;

export type TransactionOptions = NonNullable<Parameters<TransactionalDb["transaction"]>[1]>;

/**
 * Runs `fn` in one interactive ACID transaction: commits when it resolves,
 * rolls back when it throws.
 *
 * The Pool is created per invocation and always ended in `finally`. A pool
 * cached at module scope would outlive the request inside a frozen serverless
 * instance, where its idle socket is silently dropped and the next invocation
 * fails on a dead connection while the slot stays occupied on the Neon pooler.
 *
 * Reserved for multi-statement writes that must read, decide, then write
 * atomically (lead conversion, estimate version cloning, estimate send).
 * Everything else belongs on `db`, which avoids the WebSocket handshake.
 */
export async function withTransaction<T>(
  fn: (tx: DbTransaction) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  // max: 1 because a transaction is bound to exactly one connection; a larger
  // pool would only open sockets that this invocation can never use.
  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 1 });

  // An idle client that errors (for example when Neon suspends the compute)
  // emits "error" on the pool. With no listener Node treats it as an uncaught
  // exception and terminates the function instance. The failure still reaches
  // the caller through the rejected query promise, so nothing is swallowed.
  pool.on("error", () => undefined);

  try {
    const transactionalDb = drizzleWebSocket({ client: pool, schema });
    return options === undefined
      ? await transactionalDb.transaction(fn)
      : await transactionalDb.transaction(fn, options);
  } finally {
    await pool.end();
  }
}

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema.ts";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
/** A transaction handle; every repo function accepts either. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

export const migrationsFolder = path.join(path.dirname(fileURLToPath(import.meta.url)), "../drizzle");

/** Folder for the local embedded Postgres, at the workspace root. */
export function localDataDir(): string {
  if (process.env.PGLITE_DIR) return process.env.PGLITE_DIR;
  let dir = process.cwd();
  while (!existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) return path.join(process.cwd(), ".pglite");
    dir = parent;
  }
  return path.join(dir, ".pglite");
}

const globalForDb = globalThis as unknown as { stoDb?: Promise<Db> };

/**
 * Neon on Vercel uses the WebSocket Pool driver (interactive transactions, unlike neon-http);
 * locally an embedded PGlite in `.pglite/`. Both support `db.transaction`.
 */
async function connect(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    return drizzle(new Pool({ connectionString: url }), { schema }) as unknown as Db;
  }
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set. Add a Neon database to the Vercel project.");
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  return drizzle(new PGlite(localDataDir()), { schema }) as unknown as Db;
}

/** Tests: route every getDb() call to an in-memory database. */
export function useDbForTests(db: Db): void {
  globalForDb.stoDb = Promise.resolve(db);
}

/** One connection per process; reused across hot reloads in dev. */
export function getDb(): Promise<Db> {
  globalForDb.stoDb ??= connect();
  return globalForDb.stoDb;
}

/** A fresh in-memory database with migrations applied (tests). */
export async function memoryDb(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder });
  return db as unknown as Db;
}

/** Apply migrations to the configured database. */
export async function migrateDb(db: Db): Promise<void> {
  if (process.env.DATABASE_URL) {
    const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
    await migrate(db as never, { migrationsFolder });
  } else {
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    await migrate(db as never, { migrationsFolder });
  }
}

export { schema };

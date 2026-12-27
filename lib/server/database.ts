import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ApiError } from "./http";

export type Query = <T>(sql: string, params?: unknown[]) => Promise<T[]>;
type Database = {
  query: Query;
  transaction: <T>(run: (query: Query) => Promise<T>) => Promise<T>;
  close: () => Promise<void>;
};

export const demoMode =
  !process.env.VERCEL &&
  !process.env.DATABASE_URL &&
  process.env.RELAY_DEMO !== "false";

const globalDb = globalThis as typeof globalThis & {
  relayDatabase?: Promise<Database>;
};

export function database() {
  return (globalDb.relayDatabase ??= connect().catch((error) => {
    delete globalDb.relayDatabase;
    throw error;
  }));
}

async function connect(): Promise<Database> {
  const schema = () => readFile(join(process.cwd(), "db/schema.sql"), "utf8");
  if (process.env.DATABASE_URL) {
    const { Pool } = await import("pg");
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: process.env.VERCEL ? 3 : 8,
      idleTimeoutMillis: 5_000,
      connectionTimeoutMillis: 8_000,
      query_timeout: 20_000,
    });
    pool.on("error", (error) =>
      console.error("Idle Postgres connection lost", error.name),
    );
    // Serialize first-run DDL across processes.
    try {
      const { rows } = await pool.query(
        "SELECT to_regclass('relay_migrations') IS NOT NULL AS installed",
      );
      if (
        !rows[0].installed ||
        !(await pool.query("SELECT 1 FROM relay_migrations WHERE version=1"))
          .rowCount
      ) {
        await pool.query(
          "BEGIN; SELECT pg_advisory_xact_lock(21049351);\n" +
            (await schema()) +
            "\nCOMMIT;",
        );
      }
    } catch (error) {
      await pool.end();
      throw error;
    }

    return {
      query: async (sql, params) => (await pool.query(sql, params)).rows,
      async transaction(run) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const result = await run(
            async (sql, params) => (await client.query(sql, params)).rows,
          );
          await client.query("COMMIT");
          return result;
        } catch (error) {
          await client.query("ROLLBACK");
          throw error;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }

  if (process.env.VERCEL)
    throw new ApiError(503, "PostgreSQL is not configured.");
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite(
    process.env.RELAY_DATA_DIR || join(process.cwd(), ".relay"),
  );
  try {
    await db.exec(await schema());
    if (demoMode)
      await db.exec(await readFile(join(process.cwd(), "db/demo.sql"), "utf8"));
  } catch (error) {
    await db.close();
    throw error;
  }
  return {
    query: async <T>(sql: string, params?: unknown[]) =>
      (await db.query<T>(sql, params)).rows,
    transaction: (run) =>
      db.transaction((tx) =>
        run(
          async <T>(sql: string, params?: unknown[]) =>
            (await tx.query<T>(sql, params)).rows,
        ),
      ),
    close: () => db.close(),
  };
}

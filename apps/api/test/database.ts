import { describe, test } from "bun:test"
import { Client, DatabaseError } from "pg"
import { withFormerNames } from "@/core/config/former-names"
import { createDb, type Db } from "@/core/db/client"
import { migrateDatabase } from "@/core/db/migrate"
import { isLocalDatabase } from "@/core/db/tls"

export type TestDatabase = {
  /** Typed as the application client, so modules that take one accept it. */
  db: Db
  /** For code that connects on its own, such as the ops commands. */
  url: string
  drop: () => Promise<void>
}

/** Registers nothing without a database; `createTestDatabase` has then already reported the skip. */
export function describeWithDatabase<T extends TestDatabase>(
  name: string,
  database: T | undefined,
  register: (db: T) => void
) {
  if (database) describe(name, () => register(database))
}

/** Shows the reason for a skip in the list of tests. `services.test.ts` reports it in quiet runs. */
export function skipWithout(service: "PostgreSQL" | "Redis") {
  test.skip(`needs local ${service}`, () => {})
}

/**
 * A connection to the local server the database tests use, or undefined when there is none. Throws
 * instead when REQUIRE_TEST_DATABASE is set, or when the server refuses the connection.
 */
export async function connectTestServer() {
  const required = process.env.REQUIRE_TEST_DATABASE === "1"
  const url = process.env.TEST_DATABASE_URL || withFormerNames().DATABASE_URL
  if (!url || !isLocalDatabase(url)) {
    if (required)
      throw new Error("Database tests require TEST_DATABASE_URL or DATABASE_URL to point to local PostgreSQL.")
    return undefined
  }
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 2_000 })
  try {
    await client.connect()
    return { client, url }
  } catch (error) {
    await client.end().catch(() => undefined)
    if (required || error instanceof DatabaseError) throw error
    return undefined
  }
}

/**
 * A throwaway database, migrated from scratch, on the local server in TEST_DATABASE_URL, or beside
 * the development database in DATABASE_URL. Tests that
 * need real constraints use it so they never touch development data.
 *
 * Returns undefined when no local database is reachable, and reports the skip; callers skip rather
 * than fail, so the suite still runs on a machine without Postgres.
 */
export async function createTestDatabase(migrationsFolder?: string): Promise<TestDatabase | undefined> {
  const database = await openTestDatabase(migrationsFolder)
  if (!database) skipWithout("PostgreSQL")
  return database
}

/** The same database for code outside `bun test`. It is never created anywhere but locally. */
export async function openTestDatabase(migrationsFolder = "drizzle"): Promise<TestDatabase | undefined> {
  const server = await connectTestServer()
  if (!server) return undefined
  const { client: admin, url: baseUrl } = server
  const name = `csk_hub_test_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`
  try {
    await admin.query(`CREATE DATABASE "${name}"`)
  } finally {
    await admin.end()
  }

  const url = new URL(baseUrl)
  url.pathname = `/${name}`
  const db = createDb(url.toString())
  // drop() terminates connections still open to this database. An idle pooled connection then
  // reports the termination as a pool error, which would otherwise fail whichever test is running.
  db.$client.on("error", () => {})
  await migrateDatabase(db, { migrationsFolder })

  return {
    db,
    url: url.toString(),
    drop: async () => {
      await db.$client.end()
      const cleanup = new Client({ connectionString: baseUrl })
      await cleanup.connect()
      try {
        await cleanup.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`)
      } catch (error) {
        // FORCE may not terminate an autovacuum worker on the new database without
        // pg_signal_backend; a plain drop asks autovacuum to stop and waits for it instead.
        if ((error as { code?: string }).code !== "42501") throw error
        await cleanup.query(`DROP DATABASE IF EXISTS "${name}"`)
      } finally {
        await cleanup.end()
      }
    }
  }
}

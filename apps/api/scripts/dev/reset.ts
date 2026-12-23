import { sql } from "drizzle-orm"
import { type DatabaseTarget, databaseAt, localOnlyRefusal } from "@/cli/database"
import { migrationsFolder } from "@/cli/migrations-folder"
import { createDb } from "@/core/db/client"
import { migrateDatabase } from "@/core/db/migrate"
import { bootstrapOrgStructure } from "@/features/org-structure/defaults"

/**
 * Seeds stay with the seed commands, so a reset never fabricates users on its own. Local-only by
 * refusal, like seeding: there is no circumstance in which "erase production?" should be answerable
 * with yes. Returns the exit code rather than exiting, so the interactive menu can stay open.
 */
export async function resetLocalDatabase(database: DatabaseTarget): Promise<number> {
  // Judged again from the URL itself, which is all that decides what gets erased.
  const refusal = localOnlyRefusal("reset", databaseAt(database.url))
  if (refusal) {
    console.error(refusal)
    return 1
  }

  const client = createDb(database.url)
  try {
    // Dropping the schemas rather than the database needs no CREATEDB privilege, and takes the
    // migration ledger (schema "drizzle") with it so every migration runs again.
    await client.execute(sql`DROP SCHEMA IF EXISTS "drizzle" CASCADE`)
    await client.execute(sql`DROP SCHEMA IF EXISTS "public" CASCADE`)
    await client.execute(sql`CREATE SCHEMA "public"`)
    console.log(`Emptied ${database.host}.`)

    await migrateDatabase(client, { migrationsFolder: migrationsFolder() })
    await bootstrapOrgStructure(client)
  } finally {
    await client.$client.end().catch(() => {})
  }

  console.log("Migrated and created the default org structure. Seed it with: bun run ops seed-demo --yes")
  return 0
}

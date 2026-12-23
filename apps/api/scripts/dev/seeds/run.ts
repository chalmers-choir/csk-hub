import { requireLocalDatabase } from "@/cli/database"
import { createDb, type Db } from "@/core/db/client"

/** Runs one seed against the local database in DATABASE_URL, as when its script is run by hand. */
export async function runSeed(action: string, seed: (database: Db) => Promise<void>) {
  const database = createDb(requireLocalDatabase(action).url)
  try {
    await seed(database)
  } finally {
    await database.$client.end()
  }
}

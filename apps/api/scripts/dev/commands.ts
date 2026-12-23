import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import type { DevelopmentCommands } from "@/cli/cli"
import type { DatabaseTarget } from "@/cli/database"
import { createDb, type Db } from "@/core/db/client"
import { resetLocalDatabase } from "./reset"
import { runSeedDemo } from "./seeds/demo"
import { runSeedEvents } from "./seeds/events"
import { runSeedGroups } from "./seeds/groups"
import { runSeedPosts } from "./seeds/posts"
import { runSeedUsers } from "./seeds/users"

const API_ROOT = fileURLToPath(new URL("../..", import.meta.url))

function seedCommand(seed: (database: Db) => Promise<void>) {
  return async (target: DatabaseTarget) => {
    const database = createDb(target.url)
    try {
      await seed(database)
      return 0
    } finally {
      await database.$client.end()
    }
  }
}

/** The database CLI's development commands, which stay out of the release image. */
export const developmentCommands: DevelopmentCommands = {
  local: {
    reset: (target, { yes }) => resetLocalDatabase(target, { skipConfirmation: yes }),
    "seed-users": seedCommand(runSeedUsers),
    "seed-groups": seedCommand(runSeedGroups),
    "seed-posts": seedCommand(runSeedPosts),
    "seed-events": seedCommand(runSeedEvents),
    "seed-demo": seedCommand(runSeedDemo)
  },
  // The one subprocess: drizzle-kit is a program of its own, and its configuration takes the
  // database it should open from DATABASE_URL.
  studio: async (target) => {
    const studio = spawnSync("bunx", ["drizzle-kit", "studio"], {
      cwd: API_ROOT,
      stdio: "inherit",
      env: { ...process.env, DATABASE_URL: target.url }
    })
    return studio.status ?? 1
  }
}

import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import type { DevelopmentCommand } from "@/cli/cli"
import { migrate } from "@/cli/commands"
import { createDb, type Db } from "@/core/db/client"
import { user } from "@/core/db/schema/auth"
import { resetLocalDatabase } from "./reset"
import { runSeedDemo } from "./seeds/demo"
import { runSeedEvents } from "./seeds/events"
import { runSeedGroups } from "./seeds/groups"
import { runSeedPosts } from "./seeds/posts"
import { runSeedUsers } from "./seeds/users"

const API_ROOT = fileURLToPath(new URL("../..", import.meta.url))

function seed(id: string, label: string, run: (database: Db) => Promise<void>): DevelopmentCommand {
  return {
    id,
    label,
    change: "Add the example data that is missing",
    run: async (target) => {
      const database = createDb(target.url)
      try {
        await run(database)
        return 0
      } finally {
        await database.$client.end()
      }
    }
  }
}

/** The console's development commands, which stay out of the release image. */
export const developmentCommands: DevelopmentCommand[] = [
  {
    id: "studio",
    label: "Open Drizzle Studio",
    // The one subprocess: drizzle-kit is a program of its own, and its configuration takes the
    // database it should open from DATABASE_URL.
    run: async (target) => {
      const studio = spawnSync("bunx", ["drizzle-kit", "studio"], {
        cwd: API_ROOT,
        stdio: "inherit",
        env: { ...process.env, DATABASE_URL: target.url }
      })
      return studio.status ?? 1
    }
  },
  {
    id: "prepare",
    label: "Migrate, and seed the demo if there are no Users",
    change: "Apply every pending migration, and add the demo data if there are no Users",
    run: async (target) => {
      const database = createDb(target.url)
      try {
        const code = await migrate(database)
        if (code !== 0) return code
        if ((await database.$count(user)) === 0) await runSeedDemo(database)
        return 0
      } finally {
        await database.$client.end()
      }
    }
  },
  {
    id: "reset",
    label: "Erase, migrate and create the default org structure",
    change: "Erase everything in the local database and migrate it from scratch",
    run: resetLocalDatabase
  },
  seed("seed-users", "Seed 100 example Users, three of them Admins", runSeedUsers),
  seed("seed-groups", "Seed example Groups, placements and history", runSeedGroups),
  seed("seed-posts", "Seed 24 example Posts", runSeedPosts),
  seed("seed-events", "Seed example Events", runSeedEvents),
  seed("seed-demo", "Seed the complete demo (org structure, Users, Groups, Posts, Events)", runSeedDemo)
]

import { type Auth, createConfiguredAuth } from "@/core/auth"
import { getEnv } from "@/core/config/env"
import { createStorage } from "@/core/config/storage"
import { createFileStorage } from "@/core/storage"
import type { Db } from "@/core/db/client"
import { migrateDatabase } from "@/core/db/migrate"
import { provisionRuntimeRole } from "@/core/db/runtime-role"
import { authMailer } from "@/core/email"
import { bootstrapOrgStructure } from "@/features/org-structure/defaults"
import { type AdminOutcome, bootstrapAdmin, recoverAdmin } from "./admin"
import { migrationsFolder } from "./migrations-folder"

/** Command bodies. Each takes a client for the database the caller selected. */

/**
 * With `runtimeUrl` set, as in the Compose `migrate` job, it then creates or updates that URL's
 * role with data-only access, so the API never connects with schema privileges.
 */
export async function migrate(database: Db, { runtimeUrl }: { runtimeUrl?: string } = {}): Promise<number> {
  try {
    await migrateDatabase(database, { migrationsFolder: migrationsFolder() })
    console.log("Migrations applied; the database is up to date.")
    if (runtimeUrl) {
      const role = await provisionRuntimeRole(database, runtimeUrl)
      console.log(`Runtime role ${role} has data access only.`)
    }
    return 0
  } catch (error) {
    console.error("✖ Migration failed; the API must not start on this database.")
    // Drizzle wraps the database error; its message names the failing statement's problem.
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error
    console.error(cause instanceof Error ? `  ${cause.message}` : cause)
    return 1
  }
}

export async function orgBootstrap(database: Db): Promise<number> {
  const { created } = await bootstrapOrgStructure(database)
  console.log(created ? "Created missing defaults in the org structure." : "No defaults to add, nothing was created.")
  return 0
}

/**
 * Better Auth from the application's configuration, on the selected database. Admin emails carry
 * links to `APP_ORIGIN`, so it says where they will point.
 * Loading the configuration validates it and exits on anything invalid, so only the Admin
 * commands load it.
 */
export async function loadAdminAuth() {
  const env = getEnv()
  const baseURL = env.APP_ORIGIN
  console.log(
    `Email links will point to ${baseURL} (APP_ORIGIN); email delivery is ${env.mail.enabled ? "enabled" : "disabled"}.`
  )
  return (database: Db): Auth => createConfiguredAuth(database, authMailer, env)
}

export async function adminBootstrap(auth: Auth, database: Db, { email, name }: { email: string; name: string }) {
  return report(await bootstrapAdmin({ auth, database, email, name }))
}

export async function adminRecover(auth: Auth, database: Db, email: string) {
  return report(await recoverAdmin({ auth, database, email }))
}

function report(outcome: AdminOutcome): number {
  switch (outcome.kind) {
    case "invited":
      console.log("Created the Admin and requested an activation invitation.")
      return 0
    case "activation-resent":
      console.log("Requested another activation email.")
      return 0
    case "recovery-sent":
      console.log("Requested a password-reset email.")
      return 0
    case "refused":
      console.error(
        {
          "not-found": "✖ No account has that email.",
          "not-admin":
            "✖ That account is not an Admin. Use `grant-admin` to promote it; users who forgot their password use the app's reset flow.",
          deactivated: "✖ That Admin is deactivated. Reactivating an account is a separate operation."
        }[outcome.reason]
      )
      return 1
  }
}

export async function storageCleanup(database: Db): Promise<number> {
  const { deleted, failed } = await createFileStorage(database, createStorage(getEnv().runtime)).cleanup()
  console.log(`Storage cleanup: ${deleted} deleted, ${failed} failed.`)
  return failed ? 1 : 0
}

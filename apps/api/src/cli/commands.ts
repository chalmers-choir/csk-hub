import { createInterface } from "node:readline/promises"
import { getBaseURL } from "@/core/auth/base-url"
import { type Auth, createAuth } from "@/core/auth/create-auth"
import type { Db } from "@/core/db/client"
import { migrateDatabase } from "@/core/db/migrate"
import { provisionRuntimeRole } from "@/core/db/runtime-role"
import { authMailer } from "@/core/email"
import { bootstrapOrgStructure } from "@/features/org-structure/defaults"
import { type AdminOutcome, bootstrapAdmin, recoverAdmin } from "./admin"
import { migrationsFolder } from "./migrations-folder"

/** Command bodies. Each takes a client for the database the caller selected and confirmed. */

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
 * links to `BETTER_AUTH_URL`, so it says where they will point before anything is confirmed.
 * Loading the configuration validates it and exits on anything invalid, so only the Admin
 * commands load it.
 */
export async function loadAdminAuth() {
  // The configuration requires POSTGRES_URL, which these commands never dial.
  const { getEnv, isProduction } = await import("@/core/config/env")
  const env = getEnv()
  const baseURL = getBaseURL(env)
  const origin = typeof baseURL === "string" ? baseURL : (baseURL as { fallback?: string }).fallback
  console.log(`Email links will point to ${origin} (BETTER_AUTH_URL); EMAIL_MODE is ${env.EMAIL_MODE}.`)
  return (database: Db): Auth => createAuth({ database, baseURL, production: isProduction(), mailer: authMailer })
}

export async function adminBootstrap(
  auth: Auth,
  database: Db,
  { email, name, yes }: { email: string; name: string; yes: boolean }
) {
  return report(
    await bootstrapAdmin({ auth, database, email, name, confirm: (question) => confirmEmail(question, yes) })
  )
}

export async function adminRecover(auth: Auth, database: Db, email: string) {
  return report(await recoverAdmin({ auth, database, email }))
}

function report(outcome: AdminOutcome): number {
  switch (outcome.kind) {
    case "invited":
      console.log("Created the Admin and sent an activation invitation.")
      return 0
    case "activation-resent":
      console.log("Sent the activation email again.")
      return 0
    case "recovery-sent":
      console.log("Sent a password-reset email.")
      return 0
    case "unchanged":
      console.log("Nothing was changed or sent.")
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

/** Ask a yes/no question on the console. Without a terminal, only `--yes` answers it. */
async function confirmEmail(question: string, yes: boolean): Promise<boolean> {
  if (yes) return true
  if (!process.stdin.isTTY) {
    console.error(`${question}\nNo terminal to answer this; pass --yes to proceed.`)
    return false
  }
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  try {
    return /^y(es)?$/i.test((await prompt.question(`${question} [y/N] `)).trim())
  } finally {
    prompt.close()
  }
}

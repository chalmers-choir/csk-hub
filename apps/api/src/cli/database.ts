import { withFormerNames } from "@/core/config/former-names"
import { isLocalDatabase } from "@/core/db/tls"

export type DatabaseTarget = {
  url: string
  /** Host, port and database name, with any credentials removed. Safe to print. */
  host: string
  local: boolean
}

/** The one database a command may use: the runtime's own `DATABASE_URL`. */
export function configuredDatabase(
  environment: Record<string, string | undefined> = process.env
): DatabaseTarget | undefined {
  const url = withFormerNames(environment).DATABASE_URL
  return url ? databaseAt(url) : undefined
}

export function databaseAt(url: string): DatabaseTarget {
  // Text of any other form can parse as a URL whose path holds the password.
  if (!isConnectionString(url)) return { url, host: "<invalid connection string>", local: false }
  const { hostname, port, pathname } = new URL(url)
  return { url, host: `${hostname}${port ? `:${port}` : ""}${pathname}`, local: isLocalDatabase(url) }
}

export function isConnectionString(url: string): boolean {
  const parsed = URL.parse(url)
  return /^postgres(ql)?:$/.test(parsed?.protocol ?? "") && Boolean(parsed?.hostname)
}

/** Why a local-only command refused, or undefined when `database` is on this machine. */
export function localOnlyRefusal(action: string, database: DatabaseTarget | undefined): string | undefined {
  if (database?.local) return undefined
  const found = database ? ` It names ${database.host}.` : " It is not set."
  return `✖ ${action} is local-only and needs DATABASE_URL to point at a local database.${found}`
}

/** Seed scripts call this when run by hand, so they are held to the CLI's rule. */
export function requireLocalDatabase(action: string): DatabaseTarget {
  const database = configuredDatabase()
  const refusal = localOnlyRefusal(action, database)
  if (refusal) {
    console.error(refusal)
    process.exit(1)
  }
  return database as DatabaseTarget
}

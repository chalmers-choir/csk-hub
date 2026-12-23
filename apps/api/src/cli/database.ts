import { isCancel, text } from "@clack/prompts"
import { withFormerNames } from "@/core/config/former-names"
import { isLocalDatabase } from "@/core/db/tls"

/**
 * Which database a command uses, and whether it may. Both guards look only at the connection
 * string actually dialled, never at a flag, so a deployed database is guarded the same whether it
 * was chosen with `--prod` or is a container's own `DATABASE_URL`.
 */

export type DatabaseVariable = "DATABASE_URL" | "DATABASE_URL_PROD"

export type DatabaseTarget = {
  url: string
  /** Host, port and database name, with any credentials removed. Safe to print. */
  host: string
  local: boolean
}

const YELLOW = "\x1b[33m"
const BOLD = "\x1b[1m"
const RESET = "\x1b[0m"

export function selectDatabase(
  variable: DatabaseVariable,
  environment: Record<string, string | undefined> = process.env
): DatabaseTarget | undefined {
  const url = withFormerNames(environment)[variable]
  return url ? databaseAt(url) : undefined
}

export function databaseAt(url: string): DatabaseTarget {
  try {
    const parsed = new URL(url)
    const host = `${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}${parsed.pathname}`
    return { url, host, local: isLocalDatabase(url) }
  } catch {
    return { url, host: "<unparseable connection string>", local: false }
  }
}

export function missingDatabaseMessage(variable: DatabaseVariable) {
  const hint =
    variable === "DATABASE_URL_PROD"
      ? "  Set it to the direct (non-pooling) Supabase connection string — port 5432, not the\n  transaction pooler on 6543, which cannot run migrations."
      : '  Copy it from .env.example — with `docker compose -f deploy/compose.dev.yml up -d` the value is:\n  DATABASE_URL="postgresql://csk_hub:csk_hub@localhost:5433/csk_hub"'
  return `✖ ${variable} is not set.\n${hint}`
}

export type Confirmation = {
  /** `--yes`: proceed without asking. */
  yes: boolean
  interactive?: boolean
  /** Asks at the terminal and returns what was typed, or undefined when aborted. */
  ask?: (message: string) => Promise<string | undefined>
}

/** A speed bump against muscle memory, not an authorisation check. */
export async function confirmDatabaseUse(
  action: string,
  database: DatabaseTarget,
  { yes, interactive = Boolean(process.stdin.isTTY), ask = askAtTerminal }: Confirmation
): Promise<boolean> {
  if (database.local) return true

  // The banner names the host, so an operator recognises a machine they did not mean to talk to.
  console.error(`${YELLOW}${BOLD}⚠  PRODUCTION DATABASE${RESET}${YELLOW} — ${database.host}${RESET}`)

  if (yes) {
    console.error(`Proceeding with "${action}" (--yes).`)
    return true
  }

  // Refuse rather than block on a prompt nobody can answer.
  if (!interactive) {
    console.error(`✖ "${action}" needs confirmation, but there is no terminal to ask.`)
    console.error("  Pass --yes to proceed unattended.")
    return false
  }

  if ((await ask(`${action} against ${database.host}. Type "prod" to continue:`)) !== "prod") {
    console.error("Aborted.")
    return false
  }
  return true
}

async function askAtTerminal(message: string) {
  const typed = await text({
    message,
    placeholder: "prod",
    validate: (value) => (value === "prod" ? undefined : 'Type "prod" exactly, or press Ctrl+C to abort.')
  })
  return isCancel(typed) ? undefined : typed
}

/** Why a local-only command refused, or undefined when `database` is on this machine. */
export function localOnlyRefusal(action: string, database: DatabaseTarget | undefined): string | undefined {
  if (database?.local) return undefined
  const found = database ? ` It names ${database.host}.` : " It is not set."
  return `✖ ${action} is local-only and needs DATABASE_URL to point at a local database.${found}`
}

/** Seed scripts call this when run by hand, so they are held to the CLI's rule. */
export function requireLocalDatabase(action: string, url = withFormerNames().DATABASE_URL): DatabaseTarget {
  const database = url ? databaseAt(url) : undefined
  const refusal = localOnlyRefusal(action, database)
  if (refusal) {
    console.error(refusal)
    process.exit(1)
  }
  return database as DatabaseTarget
}

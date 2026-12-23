import { parseArgs } from "node:util"
import { type Command, maintenance, targetLabel } from "@chalmers-choir/maintenance"
import { DatabaseError } from "pg"
import { withFormerNames } from "@/core/config/former-names"
import { createDb, type Db } from "@/core/db/client"
import { adminBootstrap, adminRecover, loadAdminAuth, migrate, orgBootstrap } from "./commands"
import { configuredDatabase, type DatabaseTarget, isConnectionString, localOnlyRefusal } from "./database"
import { diagnostics } from "./diagnostics"
import { grantAdmin } from "./grant-admin"
import { type MigrationStatus, statusOf } from "./migration-status"

/**
 * The one maintenance console. A checkout runs it with the development commands and only on a local
 * database. The release image runs it on the database of the container it is started in.
 */

const DIM = "\x1b[2m"
const RED = "\x1b[31m"
const GREEN = "\x1b[32m"
const YELLOW = "\x1b[33m"
const RESET = "\x1b[0m"

/** What only a checkout can do: it needs the development scripts or drizzle-kit. */
export type DevelopmentCommand = {
  id: string
  label: string
  /** What it changes, for a command that writes. */
  change?: string
  run: (database: DatabaseTarget) => Promise<number>
}

/** A failure whose message is written for the operator and holds no secrets. */
class OperatorError extends Error {}

export async function runCli(argv: string[], development?: DevelopmentCommand[]): Promise<number> {
  if (argv.some((argument) => /^--prod(=|$)/.test(argument))) {
    console.error(
      "✖ --prod no longer exists, and nothing was run. To maintain a deployment, open its container's console in Portainer and run `bun cli.ts`."
    )
    return 1
  }

  const database = configuredDatabase()
  const commands = development
    ? [...apiCommands(), ...migrationCommands(), ...development.map(developmentCommand)]
    : isMigrationJob()
      ? migrationCommands()
      : apiCommands()

  let args: string[]
  try {
    args = consoleArguments(argv, commands, { development: Boolean(development) })
  } catch (error) {
    console.error(`✖ ${(error as Error).message}`)
    return 2
  }

  if (development && args[0] !== "--help") {
    const refusal = database && localOnlyRefusal("`bun run ops`", database)
    if (refusal) {
      console.error(`${refusal}\n  To maintain a deployment, open its container's console in Portainer.`)
      return 1
    }
  }

  const origin = withFormerNames().APP_ORIGIN
  const target = development
    ? "LOCAL"
    : targetLabel(origin, ["portal.chalmerssangkor.se"], "staging-portal.chalmerssangkor.se")
  const code = await maintenance(`CSK Hub · ${database?.host ?? "no database"}`, target, commands, {
    args,
    onError: (error) => console.error(`  ${explain(error, { development: Boolean(development) })}`)
  })
  if (development && (args[0] === "--help" || code === 2)) {
    console.log("In a checkout, use `bun run ops` for `bun cli.ts`. Only `reset` needs --yes there.")
  }
  return code
}

/** The one-shot migration job has the schema owner's DATABASE_URL and none of the API's settings. */
function isMigrationJob() {
  return !process.env.BETTER_AUTH_SECRET
}

function apiCommands(): Command[] {
  const origin = withFormerNames().APP_ORIGIN || "the default APP_ORIGIN"
  const email = { name: "EMAIL", message: "Email", validate: validateEmail }
  return [
    {
      group: "Diagnostics",
      id: "diagnostics",
      label: "Check the database, Redis, email and push settings",
      effect: "read",
      run: () => diagnostics()
    },
    {
      group: "Organisation",
      id: "org bootstrap",
      label: "Create missing default Choirs, Sections and Groups",
      effect: "write",
      change: "Create the missing default Choirs, Sections and Groups",
      run: () => withDatabase(orgBootstrap)
    },
    {
      group: "Admins",
      id: "admin bootstrap",
      label: "Invite an Admin, or resend their activation or recovery email",
      effect: "write",
      change: `Email an Admin invitation linking to ${origin} (an existing Admin gets a new activation or reset link)`,
      argument: {
        name: '"NAME <EMAIL>"',
        message: "Name and email, as Name <email>",
        validate: (value) => (parseMailbox(value) ? undefined : "Write it as Name <email>.")
      },
      run: async (value) => {
        const admin = parseMailbox(value) as NonNullable<ReturnType<typeof parseMailbox>>
        const auth = await loadAdminAuth()
        return withDatabase((database) => adminBootstrap(auth(database), database, admin))
      }
    },
    {
      group: "Admins",
      id: "admin recover",
      label: "Send an existing Admin a password-reset email",
      effect: "write",
      change: `Send a password-reset email linking to ${origin}`,
      argument: email,
      run: async (value) => {
        const auth = await loadAdminAuth()
        return withDatabase((database) => adminRecover(auth(database), database, value as string))
      }
    },
    {
      group: "Admins",
      id: "grant-admin",
      label: "Make an existing User an Admin",
      effect: "write",
      change: "Grant full administration",
      argument: email,
      run: (value) => withDatabase((database, { host }) => grantAdmin(database, value as string, host))
    }
  ]
}

function migrationCommands(): Command[] {
  return [
    {
      group: "Migrations",
      id: "status",
      label: "Show the migration status",
      effect: "read",
      run: async () => {
        const status = await statusOf(requireDatabase())
        console.log(describe(status))
        return status.kind === "ok" ? 0 : 1
      }
    },
    {
      group: "Migrations",
      id: "migrate",
      label: "Apply pending migrations",
      effect: "write",
      change: "Apply every pending migration",
      run: () =>
        withDatabase(async (database, target) => {
          const code = await migrate(database, { runtimeUrl: process.env.POSTGRES_RUNTIME_URL || undefined })
          if (code === 0) console.log(describe(await statusOf(target)))
          return code
        })
    }
  ]
}

function developmentCommand({ id, label, change, run }: DevelopmentCommand): Command {
  const command = { group: "Development", id, label, run: () => run(requireDatabase()) }
  return change ? { ...command, effect: "write", change } : { ...command, effect: "read" }
}

function requireDatabase(): DatabaseTarget {
  const database = configuredDatabase()
  if (!database) throw new OperatorError("DATABASE_URL is not set. For local development, copy it from .env.example.")
  if (!isConnectionString(database.url)) throw new OperatorError("DATABASE_URL is not a valid connection string.")
  return database
}

async function withDatabase(work: (database: Db, target: DatabaseTarget) => Promise<number>): Promise<number> {
  const target = requireDatabase()
  const database = createDb(target.url)
  try {
    return await work(database, target)
  } finally {
    await database.$client.end().catch(() => {})
  }
}

/**
 * Hub's own arguments as the shared console takes them: one value per command and `--yes` last. It
 * keeps `--email` and `--name`, `--yes` on commands that only read, and unattended `migrate --yes`.
 */
function consoleArguments(argv: string[], commands: Command[], { development }: { development: boolean }): string[] {
  const { values, positionals } = parseArgs({
    args: argv,
    options: {
      help: { type: "boolean", short: "h" },
      simple: { type: "boolean" },
      yes: { type: "boolean", short: "y" },
      "allow-unknown-target": { type: "boolean" },
      email: { type: "string" },
      name: { type: "string" }
    },
    allowPositionals: true,
    strict: true
  })
  if (values.help) return ["--help"]
  if (positionals.length === 0) return values.simple ? ["--simple"] : []

  const args = [...positionals]
  if (values.email) args.push(values.name ? `${values.name} <${values.email}>` : values.email)

  const command = commands.find(({ id }) => `${positionals.join(" ")} `.startsWith(`${id} `))
  if (command?.effect !== "write") return args
  // A checkout only reaches a local database, where erasing it is the one change worth a flag.
  if (!values.yes && !(development && command.id !== "reset")) return args
  // The migration job has no public origin that could identify its target.
  if (values["allow-unknown-target"] || command.id === "migrate") args.push("--allow-unknown-target")
  return [...args, "--yes"]
}

function validateEmail(value: string | undefined) {
  return value && /^[^\s<>@]+@[^\s<>@]+$/.test(value) ? undefined : "Enter an email address."
}

function parseMailbox(value: string | undefined) {
  const [, name, email] = value?.match(/^\s*([^<>]*[^<>\s])\s*<([^<>]+)>\s*$/) ?? []
  return name && email && !validateEmail(email) ? { name, email } : undefined
}

/** Drizzle's own messages quote the statement's values, so a deployment shows only the cause. */
function explain(error: unknown, { development }: { development: boolean }): string {
  if (!(error instanceof Error)) return "Unknown error"
  if (error.cause instanceof Error) return explain(error.cause, { development })
  if (development || error instanceof OperatorError || error instanceof DatabaseError) return error.message
  return (error as { code?: string }).code ?? error.name
}

function describe(status: MigrationStatus): string {
  if (status.kind === "unreachable") {
    return `${RED}unreachable${RESET} ${DIM}${status.host}${RESET}\n  ${DIM}${status.reason}${RESET}`
  }
  const total = status.applied.length + status.pending.length
  if (status.pending.length === 0) {
    return `${GREEN}up to date${RESET} ${DIM}${status.host} — ${total} migration(s)${RESET}`
  }
  const behind = `${YELLOW}${status.pending.length} behind${RESET}`
  const pending = status.pending.map((tag) => `\n  ${DIM}pending: ${tag}${RESET}`).join("")
  return `${behind} ${DIM}${status.host} — ${status.applied.length}/${total} applied${RESET}${pending}`
}

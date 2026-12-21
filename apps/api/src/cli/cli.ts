import { parseArgs } from "node:util"
import { intro, isCancel, log, outro, select, spinner, text } from "@clack/prompts"
import { createDb, type Db } from "@/core/db/client"
import { adminBootstrap, adminRecover, loadAdminAuth, migrate, orgBootstrap } from "./commands"
import {
  confirmDatabaseUse,
  type DatabaseTarget,
  type DatabaseVariable,
  localOnlyRefusal,
  missingDatabaseMessage,
  selectDatabase
} from "./database"
import { grantAdmin } from "./grant-admin"
import { type MigrationStatus, statusOf } from "./migration-status"

/**
 * The one database CLI. `bun run ops` runs it from a checkout with the development commands; the
 * release image bundles it without them.
 */

const DIM = "\x1b[2m"
const RED = "\x1b[31m"
const GREEN = "\x1b[32m"
const YELLOW = "\x1b[33m"
const RESET = "\x1b[0m"

const PRODUCTION_COMMANDS = {
  status: "Migration status",
  migrate: "Run migrations",
  studio: "Open Drizzle Studio",
  "org bootstrap": "Create missing default Choirs, Sections and groups",
  "admin bootstrap": "Invite an Admin, or resend their activation or recovery email",
  "admin recover": "Send an existing Admin a password-reset email",
  "grant-admin": "Make an existing user an Admin"
} as const

/** Never run against any database that is not on this machine. */
const LOCAL_COMMANDS = {
  reset: "Reset: erase, migrate and create the default org structure",
  "seed-users": "Seed 100 example users, three of them Admins",
  "seed-groups": "Seed example groups, placements and history",
  "seed-posts": "Seed 24 example Posts",
  "seed-events": "Seed example Events",
  "seed-demo": "Seed the complete demo (org structure, users, groups, Posts, Events)"
} as const

export type LocalCommand = keyof typeof LOCAL_COMMANDS
type Command = keyof typeof PRODUCTION_COMMANDS | LocalCommand

/** What only a checkout can do: it needs the development scripts or drizzle-kit. */
export type DevelopmentCommands = {
  local: Record<LocalCommand, (database: DatabaseTarget, options: { yes: boolean }) => Promise<number>>
  studio: (database: DatabaseTarget) => Promise<number>
}

const USAGE = `Usage: bun run ops [command] [--prod] [--yes] [--help]   (in the release image: bun cli.js)

  status                                     migration status of POSTGRES_URL and POSTGRES_URL_PROD
  migrate                                    apply pending migrations
  studio                                     Drizzle Studio (checkout only)
  org bootstrap                              create missing default Choirs, Sections and groups
  admin bootstrap --email <email> --name <name>
  admin recover --email <email>              send a password-reset email to an existing Admin
  grant-admin <email>                        make an existing user an Admin

Local databases only (checkout only):
  ${Object.keys(LOCAL_COMMANDS).join(", ")}

--prod uses POSTGRES_URL_PROD instead of POSTGRES_URL. Any database that is not on this
machine asks you to type "prod"; --yes skips the question.`

type Options = { prod: boolean; yes: boolean; email?: string; name?: string }

class UsageError extends Error {}

export async function runCli(argv: string[], development?: DevelopmentCommands): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: {
        help: { type: "boolean", short: "h" },
        prod: { type: "boolean", default: false },
        yes: { type: "boolean", short: "y", default: false },
        email: { type: "string" },
        name: { type: "string" }
      },
      allowPositionals: true,
      strict: true
    })
    if (values.help) {
      console.log(USAGE)
      return 0
    }
    if (positionals.length === 0) return await menu(values, development)
    const [command, rest] = parseCommand(positionals)
    return await run(command, rest, values, development)
  } catch (error) {
    if (error instanceof UsageError || (error as { code?: string }).code?.startsWith("ERR_PARSE_ARGS")) {
      console.error(`✖ ${(error as Error).message}\n\n${USAGE}`)
      return 1
    }
    console.error(`✖ ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}

function isCommand(value: string): value is Command {
  return Object.hasOwn(PRODUCTION_COMMANDS, value) || Object.hasOwn(LOCAL_COMMANDS, value)
}

function parseCommand(positionals: string[]): [Command, string[]] {
  for (const words of [2, 1]) {
    const name = positionals.slice(0, words).join(" ")
    if (positionals.length >= words && isCommand(name)) return [name, positionals.slice(words)]
  }
  throw new UsageError(`Unknown command "${positionals.join(" ")}".`)
}

async function run(
  command: Command,
  rest: string[],
  options: Options,
  development: DevelopmentCommands | undefined
): Promise<number> {
  const expected = command === "grant-admin" ? 1 : 0
  if (rest.length > expected) throw new UsageError(`Unexpected argument "${rest[expected]}".`)

  if (isLocalCommand(command)) return runLocalCommand(command, options, development)
  if (command === "status") return showStatus(options)

  if (command === "studio" && !development) {
    console.error("✖ Studio needs drizzle-kit, which is not in this image. Run `bun run ops studio` from a checkout.")
    return 1
  }

  // Everything the command needs is read before anyone is asked to confirm.
  const { action, work } = await prepare(command as ProductionCommand, rest, options, development)
  const variable = variableFor(options)
  const target = selectDatabase(variable)
  if (!target) {
    console.error(missingDatabaseMessage(variable))
    return 1
  }
  if (!(await confirmDatabaseUse(action, target, { yes: options.yes }))) return 1

  const database = createDb(target.url)
  try {
    return await work(database, target)
  } finally {
    await database.$client.end().catch(() => {})
  }
}

type ProductionCommand = Exclude<keyof typeof PRODUCTION_COMMANDS, "status">

type Prepared = {
  /** What the operator is asked to confirm. */
  action: string
  work: (database: Db, target: DatabaseTarget) => Promise<number>
}

async function prepare(
  command: ProductionCommand,
  rest: string[],
  options: Options,
  development: DevelopmentCommands | undefined
): Promise<Prepared> {
  const action = PRODUCTION_COMMANDS[command]
  switch (command) {
    case "migrate": {
      // The runtime role belongs to the environment's own migrate job, never to --prod from a laptop.
      const runtimeUrl = options.prod ? undefined : process.env.POSTGRES_RUNTIME_URL || undefined
      return {
        action,
        work: async (database, target) => {
          const code = await migrate(database, { runtimeUrl })
          if (code === 0) log.message(describe(options.prod ? "prod" : "local", await statusOf(target)))
          return code
        }
      }
    }
    case "studio":
      return { action, work: (_, target) => (development as DevelopmentCommands).studio(target) }
    case "org bootstrap":
      return { action, work: orgBootstrap }
    case "grant-admin": {
      const email = required(rest[0] ?? options.email, "grant-admin <email>")
      return { action: `Grant admin to ${email}`, work: (database, target) => grantAdmin(database, email, target.host) }
    }
    case "admin bootstrap": {
      const email = required(options.email, "--email")
      const name = required(options.name, "--name")
      const auth = await loadAdminAuth()
      return {
        action: `Invite the Admin ${email}`,
        work: (database) => adminBootstrap(auth(database), database, { email, name, yes: options.yes })
      }
    }
    case "admin recover": {
      const email = required(options.email, "--email")
      const auth = await loadAdminAuth()
      return {
        action: `Send ${email} a password reset`,
        work: (database) => adminRecover(auth(database), database, email)
      }
    }
  }
}

function isLocalCommand(command: Command): command is LocalCommand {
  return Object.hasOwn(LOCAL_COMMANDS, command)
}

async function runLocalCommand(command: LocalCommand, options: Options, development: DevelopmentCommands | undefined) {
  if (options.prod) {
    console.error(`✖ ${command} is local-only and never runs against production. Run without --prod.`)
    return 1
  }
  const target = selectDatabase("POSTGRES_URL")
  const refusal = localOnlyRefusal(command, target)
  if (refusal) {
    console.error(refusal)
    return 1
  }
  if (!development) {
    console.error(`✖ ${command} is a development command, which is not in this image. Run it from a checkout.`)
    return 1
  }
  return development.local[command](target as DatabaseTarget, { yes: options.yes })
}

function variableFor({ prod }: { prod: boolean }): DatabaseVariable {
  return prod ? "POSTGRES_URL_PROD" : "POSTGRES_URL"
}

function required(value: string | undefined, flag: string): string {
  if (!value?.trim()) throw new UsageError(`${flag} is required.`)
  return value.trim()
}

/** Both databases side by side. A deployed one is read only once confirmed, like any other use. */
async function showStatus(options: { yes: boolean }): Promise<number> {
  const rows: { label: string; target: DatabaseTarget | undefined; allowed: boolean }[] = []
  for (const [label, variable] of [
    ["local", "POSTGRES_URL"],
    ["prod", "POSTGRES_URL_PROD"]
  ] as const) {
    const target = selectDatabase(variable)
    const allowed = target
      ? await confirmDatabaseUse(`Read the migration status of ${variable}`, target, { yes: options.yes })
      : true
    rows.push({ label: target && !target.local && label === "local" ? "remote" : label, target, allowed })
  }

  const progress = process.stdout.isTTY ? spinner() : undefined
  progress?.start("Reading migration ledgers")
  const lines = await Promise.all(
    rows.map(async ({ label, target, allowed }) => {
      if (!target) {
        const variable = label === "prod" ? "POSTGRES_URL_PROD" : "POSTGRES_URL"
        return `${label.padEnd(6)} ${DIM}not configured (set ${variable} to enable)${RESET}`
      }
      if (!allowed) return `${label.padEnd(6)} ${DIM}not read ${target.host}: not confirmed${RESET}`
      return describe(label, await statusOf(target))
    })
  )
  progress?.stop("Migration status")
  log.message(lines.join("\n"))
  return rows.every(({ allowed }) => allowed) ? 0 : 1
}

function describe(label: string, status: MigrationStatus): string {
  const name = label.padEnd(6)

  if (status.kind === "unreachable") {
    return `${name} ${RED}unreachable${RESET} ${DIM}${status.host}${RESET}\n       ${DIM}${status.reason}${RESET}`
  }

  const total = status.applied.length + status.pending.length

  if (status.pending.length === 0) {
    return `${name} ${GREEN}up to date${RESET} ${DIM}${status.host} — ${total} migration(s)${RESET}`
  }

  const behind = `${YELLOW}${status.pending.length} behind${RESET}`
  const pending = status.pending.map((tag) => `\n       ${DIM}pending: ${tag}${RESET}`).join("")

  return `${name} ${behind} ${DIM}${status.host} — ${status.applied.length}/${total} applied${RESET}${pending}`
}

/** With no command: the status and, at a terminal, a menu. */
async function menu(options: Options, development: DevelopmentCommands | undefined): Promise<number> {
  const variable = variableFor(options)
  intro(`csk-hub ops  ${DIM}(target: ${variable})${RESET}`)
  const code = await showStatus(options)

  // Without a terminal there is nobody to answer a prompt, so stop after the status.
  if (!process.stdin.isTTY) {
    outro("")
    return code
  }

  while (true) {
    const choice = await select<Command | "exit">({
      message: "What would you like to do?",
      options: [
        ...Object.entries(PRODUCTION_COMMANDS).map(([value, label]) => ({
          value: value as Command,
          label,
          hint: value === "status" ? undefined : `against ${variable}`
        })),
        // Shown only where they can run.
        ...(development && !options.prod
          ? Object.entries(LOCAL_COMMANDS).map(([value, label]) => ({
              value: value as Command,
              label,
              hint: "local only"
            }))
          : []),
        { value: "exit" as const, label: "Exit" }
      ]
    })

    if (isCancel(choice) || choice === "exit") break

    const answers = await askArguments(choice)
    if (!answers) continue
    await run(choice, [], { ...options, ...answers }, development).catch((error: unknown) => {
      console.error(`✖ ${error instanceof Error ? error.message : String(error)}`)
    })
  }
  outro("Done.")
  return 0
}

async function askArguments(command: Command): Promise<{ email?: string; name?: string } | undefined> {
  const needsEmail = command === "grant-admin" || command.startsWith("admin ")
  if (!needsEmail) return {}
  const email = await text({
    message: "Email:",
    validate: (value) => (value?.includes("@") ? undefined : "Enter an email address.")
  })
  if (isCancel(email)) return undefined
  if (command !== "admin bootstrap") return { email }
  const name = await text({ message: "Name:", validate: (value) => (value?.trim() ? undefined : "Enter a name.") })
  return isCancel(name) ? undefined : { email, name }
}

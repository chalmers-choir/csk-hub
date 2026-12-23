import { afterAll, describe, expect, setDefaultTimeout, test } from "bun:test"
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { eq, sql } from "drizzle-orm"
import { Client } from "pg"
import { user } from "@/core/db/schema/auth"
import { createTestDatabase } from "../../test/database"
import { cliEnvironment, fakeRemoteUrl, runCli } from "./test-support"

const ROOT = join(import.meta.dir, "../..")

/** Every command that ships in the release image, as an operator would type it. */
const SHIPPED = [
  ["diagnostics"],
  ["status"],
  ["migrate"],
  ["org", "bootstrap"],
  ["admin", "bootstrap", "--email", "person@example.test", "--name", "Person"],
  ["admin", "recover", "--email", "person@example.test"],
  ["grant-admin", "person@example.test"]
]

const DEVELOPMENT_ONLY = ["studio", "reset", "seed-users", "seed-groups", "seed-posts", "seed-events", "seed-demo"]

const image = { entry: ["src/cli/index.ts"] }
const unusedUrl = "postgresql://nobody@localhost:1/unused"

// Each case below starts its own CLI process and shares nothing, so they run concurrently.
// Many start at once, so on a small CI runner each can take longer than the default five seconds.
setDefaultTimeout(60_000)

test.concurrent.each(["--help", "-h"])(
  "prints usage and exits successfully for %s without a database",
  async (flag) => {
    const { code, output } = await runCli([flag], {})

    expect(code).toBe(0)
    expect(output).toContain("bun run ops")
    expect(output).toContain("seed-demo")
  }
)

describe("a checkout", () => {
  test.concurrent.each([...SHIPPED, ...DEVELOPMENT_ONLY.map((command) => [command])].map((command) => [command]))(
    "refuses %p on a database that is not local, even with --yes",
    async (command) => {
      const { code, output } = await runCli([...command, "--yes"], {
        ...cliEnvironment.auth,
        DATABASE_URL: fakeRemoteUrl
      })

      expect(code).toBe(1)
      expect(output).toContain("local-only")
      expect(output).toContain("db.invalid:5432/csk_hub")
      expect(output).not.toContain("hunter2")
    }
  )

  test("never uses a leftover production connection string", async () => {
    const { code, output } = await runCli(["status"], {
      DATABASE_URL_PROD: fakeRemoteUrl,
      POSTGRES_URL_PROD: fakeRemoteUrl
    })
    expect(code).toBe(1)
    expect(output).toContain("DATABASE_URL is not set")
    expect(output).not.toContain("db.invalid")
  })

  test("reset needs --yes", async () => {
    const { code, output } = await runCli(["reset"], { DATABASE_URL: unusedUrl })
    expect(code).toBe(2)
    expect(output).toContain("reset --yes")
  })
})

test.concurrent.each([
  ["a checkout", {}],
  ["the release image", image]
])("%s rejects --prod before doing anything, even with --yes", async (_, options) => {
  for (const args of [["migrate", "--prod", "--yes"], ["--prod"], ["status", "--prod=true"]]) {
    const { code, output } = await runCli(args, { DATABASE_URL: unusedUrl, DATABASE_URL_PROD: fakeRemoteUrl }, options)
    expect(code).toBe(1)
    expect(output).toContain("--prod no longer exists")
    expect(output).not.toContain("unused")
  }
})

describe("the release image", () => {
  const api = { ...cliEnvironment.auth, DATABASE_URL: fakeRemoteUrl }

  test("offers the API container its own commands, and names the target without credentials", async () => {
    const { code, output } = await runCli([], { ...api, APP_ORIGIN: "https://portal.chalmerssangkor.se" }, image)
    expect(code).toBe(0)
    expect(output).toContain("db.invalid:5432/csk_hub")
    expect(output).toContain("PRODUCTION")
    expect(output).not.toContain("hunter2")
    for (const command of ["diagnostics", "org bootstrap", "admin bootstrap", "admin recover", "grant-admin"]) {
      expect(output).toContain(`bun cli.ts ${command}`)
    }
    for (const command of ["status", "migrate", ...DEVELOPMENT_ONLY]) {
      expect(output).not.toContain(`bun cli.ts ${command}`)
    }
  })

  test("offers the migration job only its own commands", async () => {
    const { output } = await runCli(["--help"], { BETTER_AUTH_SECRET: "", DATABASE_URL: fakeRemoteUrl }, image)
    expect(output.match(/bun cli\.ts (?!\(|--simple)\S+/g)).toEqual(["bun cli.ts status", "bun cli.ts migrate"])
  })

  test("needs --yes to write, and names the environment", async () => {
    const refused = await runCli(["org", "bootstrap"], api, image)
    expect(refused.code).toBe(2)
    expect(refused.output).toContain("org bootstrap --yes")

    const unknown = await runCli(["org", "bootstrap", "--yes"], api, image)
    expect(unknown.code).toBe(1)
    expect(unknown.output).toContain("blocked because the target is unknown")
  })

  test("the numbered menu writes nothing when the operator declines or the input ends", async () => {
    const environment = { ...api, APP_ORIGIN: "http://localhost:3000" }
    // Organisation, its one command, decline, exit.
    const declined = await runCli(["--simple"], environment, { ...image, input: "2\n1\nn\n4\n" })
    expect(declined.output).toContain("Create the missing default Choirs, Sections and Groups?")
    expect(declined.output).toContain("Console closed.")
    expect(declined.output).not.toContain("failed")
    expect(declined.output).not.toContain("\x1b")
    expect(declined.code).toBe(0)

    const ended = await runCli(["--simple"], environment, { ...image, input: "2\n1\n" })
    expect(ended.output).toContain("Console closed.")
    expect(ended.output).not.toContain("failed")
  })

  test.concurrent.each(DEVELOPMENT_ONLY)("has no %s", async (command) => {
    const { code } = await runCli([command, "--yes"], { ...cliEnvironment.auth, DATABASE_URL: unusedUrl }, image)
    expect(code).toBe(2)
  })

  test("does not print an invalid connection string", async () => {
    const { code, output } = await runCli(
      ["org", "bootstrap", "--yes"],
      { ...api, APP_ORIGIN: "http://localhost:3000", DATABASE_URL: "operator:hunter2 at db" },
      image
    )
    expect(code).toBe(1)
    expect(output).toContain("not a valid connection string")
    expect(output).not.toContain("hunter2")
  })
})

describe("usage", () => {
  test.concurrent.each([
    [["seed-admin"]],
    [["reference-data"]],
    [["nonsense"]],
    [["migrate", "extra"]],
    [["admin", "bootstrap", "--email", "person@example.test"]],
    [["grant-admin", "not-an-email"]],
    [["migrate", "--unknown"]]
  ])("rejects %p", async (args) => {
    const { code } = await runCli(args, { DATABASE_URL: unusedUrl })
    expect(code).toBe(2)
  })
})

const database = await createTestDatabase()

describe.skipIf(!database)("commands against a local database", () => {
  const t = database as NonNullable<typeof database>
  const folders: string[] = []
  const roles: string[] = []
  afterAll(async () => {
    for (const folder of folders) rmSync(folder, { recursive: true, force: true })
    await t.drop()
    // Roles belong to the whole server, not the dropped database.
    const admin = new Client({ connectionString: process.env.DATABASE_URL })
    await admin.connect()
    for (const role of roles) await admin.query(`DROP ROLE IF EXISTS "${role}"`)
    await admin.end()
  })

  const run = (args: string[], environment: Record<string, string> = {}, entry?: string[]) =>
    runCli(args, { DATABASE_URL: t.url, ...environment }, { entry })

  test("migrate applies pending migrations, needing only DATABASE_URL", async () => {
    await t.db.execute(sql`DROP SCHEMA "drizzle" CASCADE`)
    await t.db.execute(sql`DROP SCHEMA "public" CASCADE`)
    await t.db.execute(sql`CREATE SCHEMA "public"`)

    const { code, output } = await run(["migrate"], { BETTER_AUTH_SECRET: "", VAPID_PRIVATE_KEY: "" })

    expect(output).toContain("Migrations applied")
    expect(code).toBe(0)
    const status = await run(["status"])
    expect(status.output).toContain("up to date")
  }, 60_000)

  test("migrate gives the runtime role data access only, and rotates its password on every run", async () => {
    const role = `csk_hub_runtime_${crypto.randomUUID().replaceAll("-", "").slice(0, 8)}`
    roles.push(role)
    function runtimeUrl(password: string) {
      const url = new URL(t.url)
      url.username = role
      url.password = password
      return url.toString()
    }
    async function asRuntime(statement: string) {
      const client = new Client({ connectionString: runtimeUrl("second-password") })
      await client.connect()
      try {
        return await client.query(statement)
      } finally {
        await client.end()
      }
    }

    for (const password of ["first-password", "second-password"]) {
      const { code, output } = await run(["migrate"], { POSTGRES_RUNTIME_URL: runtimeUrl(password) })
      expect(output).toContain(role)
      expect(code).toBe(0)
    }

    await asRuntime(
      `INSERT INTO "location" ("id", "name") VALUES ('00000000-0000-4000-8000-000000000001', 'Runtime role check')`
    )
    await asRuntime(`DELETE FROM "location" WHERE "id" = '00000000-0000-4000-8000-000000000001'`)
    for (const statement of [
      "CREATE TABLE runtime_probe (id int)",
      'DROP TABLE "location"',
      'ALTER TABLE "location" ADD COLUMN x int',
      "SELECT count(*) FROM drizzle.__drizzle_migrations"
    ]) {
      await expect(asRuntime(statement)).rejects.toMatchObject({ code: "42501" })
    }
  }, 60_000)

  test("migrate exits non-zero when a migration fails, so Compose never starts the API", async () => {
    const folder = mkdtempSync(join(tmpdir(), "csk-migrations-"))
    folders.push(folder)
    cpSync(join(ROOT, "drizzle"), folder, { recursive: true })
    const broken = join(folder, "29991231235959_broken")
    cpSync(join(ROOT, "drizzle", "20261102205910_add-realtime-delivery"), broken, { recursive: true })
    writeFileSync(join(broken, "migration.sql"), "SELECT * FROM a_table_that_does_not_exist;")

    const { code, output } = await run(["migrate"], { MIGRATIONS_FOLDER: folder })

    expect(code).toBe(1)
    expect(output).toContain("Migration failed")
    expect(output).toContain("a_table_that_does_not_exist")
  }, 60_000)

  test("org bootstrap creates the default org structure once", async () => {
    expect((await run(["org", "bootstrap"])).output).toContain("Created missing defaults")
    const again = await run(["org", "bootstrap"])
    expect(again.output).toContain("nothing was created")
    expect(again.code).toBe(0)
  }, 30_000)

  test("grant-admin makes an existing User an Admin, keeping their other roles", async () => {
    await t.db.insert(user).values({ id: "member", name: "Member", email: "member@example.test", role: "user" })
    const role = async () => (await t.db.select().from(user).where(eq(user.id, "member")))[0]?.role

    const granted = await run(["grant-admin", "MEMBER@example.test"])
    expect(granted.code).toBe(0)
    expect(await role()).toBe("user,admin")

    const again = await run(["grant-admin", "member@example.test"])
    expect(again.output).toContain("already an admin")
    expect(await role()).toBe("user,admin")
  }, 30_000)

  test("grant-admin warns that a deactivated User stays deactivated, and refuses an unknown email", async () => {
    await t.db.insert(user).values({ id: "gone", name: "Gone", email: "gone@example.test", role: "user", banned: true })

    const deactivated = await run(["grant-admin", "gone@example.test"])
    expect(deactivated.output).toContain("deactivated")
    expect((await t.db.select().from(user).where(eq(user.id, "gone")))[0]?.banned).toBe(true)

    const unknown = await run(["grant-admin", "nobody@example.test"])
    expect(unknown.code).toBe(1)
    expect(unknown.output).toContain("No user with email")
  }, 30_000)

  test("the bundle shipped in the image runs the admin commands", async () => {
    const outdir = mkdtempSync(join(tmpdir(), "csk-cli-"))
    folders.push(outdir)
    // The same build as deploy/Dockerfile.
    const build = Bun.spawnSync(
      [
        process.execPath,
        "build",
        "src/cli/index.ts",
        "--target=bun",
        "--external=pg-native",
        `--outfile=${join(outdir, "cli.js")}`
      ],
      { cwd: ROOT, stdout: "pipe", stderr: "pipe" }
    )
    expect(build.exitCode).toBe(0)
    cpSync(join(ROOT, "drizzle"), join(outdir, "drizzle"), { recursive: true })
    const entry = [join(outdir, "cli.js")]
    const deployed = { ...cliEnvironment.auth, APP_ORIGIN: "http://localhost:3000" }

    const invited = await run(
      ["admin", "bootstrap", "--email", "first@example.test", "--name", "First", "--yes"],
      deployed,
      entry
    )
    expect(invited.output).toContain("/api/auth/magic-link/verify?token=")
    expect(invited.code).toBe(0)

    const refused = await run(["admin", "recover", "--email", "nobody@example.test", "--yes"], deployed, entry)
    expect(refused.output).toContain("No account has that email")
    expect(refused.code).toBe(1)

    const job = { BETTER_AUTH_SECRET: "" }
    expect((await run(["migrate", "--yes"], job, entry)).code).toBe(0)
    const status = await run(["status", "--yes"], job, entry)
    expect(status.output).toContain("up to date")
    expect(status.code).toBe(0)
  }, 90_000)
})

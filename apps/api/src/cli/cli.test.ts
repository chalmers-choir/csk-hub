import { afterAll, describe, expect, setDefaultTimeout, spyOn, test } from "bun:test"
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { eq, sql } from "drizzle-orm"
import { Client } from "pg"
import { user } from "@/core/db/schema/auth"
import { createTestDatabase } from "../../test/database"
import { confirmDatabaseUse, selectDatabase } from "./database"
import { cliEnvironment, fakeRemoteUrl, runCli } from "./test-support"

const ROOT = join(import.meta.dir, "../..")

/** Every command that may reach production, as an operator would type it. */
const PRODUCTION_CAPABLE = [
  ["status"],
  ["migrate"],
  ["studio"],
  ["org", "bootstrap"],
  ["admin", "bootstrap", "--email", "person@example.test", "--name", "Person"],
  ["admin", "recover", "--email", "person@example.test"],
  ["grant-admin", "person@example.test"]
]

const LOCAL_ONLY = ["reset", "seed-users", "seed-groups", "seed-posts", "seed-events", "seed-demo"]

// Each case below starts its own CLI process and shares nothing, so they run concurrently.
// Many start at once, so on a small CI runner each can take longer than the default five seconds.
setDefaultTimeout(60_000)

test.concurrent.each(["--help", "-h"])(
  "prints usage and exits successfully for %s without a database",
  async (flag) => {
    const { code, output } = await runCli([flag], {})

    expect(code).toBe(0)
    expect(output).toContain("Usage: bun run ops")
  }
)

describe("production guard", () => {
  describe.each(PRODUCTION_CAPABLE.map((command) => ({ name: command.join(" "), command })))("$name", ({ command }) => {
    test.concurrent.each([
      ["with --prod", ["--prod"], { DATABASE_URL: "", DATABASE_URL_PROD: fakeRemoteUrl }],
      ["as DATABASE_URL, without --prod", [], { DATABASE_URL: fakeRemoteUrl, DATABASE_URL_PROD: "" }]
    ])("refuses a non-local database %s when nobody can confirm", async (_, flags, environment) => {
      const { code, output } = await runCli([...command, ...flags], { ...cliEnvironment.auth, ...environment })

      expect(code).toBe(1)
      expect(output).toContain("PRODUCTION DATABASE")
      expect(output).toContain("db.invalid:5432/csk_hub")
      expect(output).toContain("--yes")
      expect(output).not.toContain("hunter2")
    })
  })

  const remote = selectDatabase("DATABASE_URL", { DATABASE_URL: fakeRemoteUrl }) as NonNullable<
    ReturnType<typeof selectDatabase>
  >

  async function confirm(options: { yes?: boolean; interactive: boolean; typed?: string }) {
    const asked: string[] = []
    const error = spyOn(console, "error").mockImplementation(() => {})
    try {
      const allowed = await confirmDatabaseUse("Run migrations", remote, {
        yes: options.yes ?? false,
        interactive: options.interactive,
        ask: async (message) => {
          asked.push(message)
          return options.typed
        }
      })
      return { allowed, asked }
    } finally {
      error.mockRestore()
    }
  }

  test("requires typing prod at a terminal", async () => {
    expect(await confirm({ interactive: true, typed: "prod" })).toMatchObject({ allowed: true })
    expect(await confirm({ interactive: true, typed: "yes" })).toMatchObject({ allowed: false })
    expect(await confirm({ interactive: true, typed: undefined })).toMatchObject({ allowed: false })
  })

  test("--yes skips the prompt, with or without a terminal", async () => {
    for (const interactive of [true, false]) {
      expect(await confirm({ yes: true, interactive })).toEqual({ allowed: true, asked: [] })
    }
  })

  test("a local database needs no confirmation, whatever variable names it", async () => {
    const local = selectDatabase("DATABASE_URL_PROD", {
      DATABASE_URL_PROD: "postgresql://u:p@127.0.0.1:5432/csk"
    })
    expect(local?.local).toBe(true)
  })

  test("--prod without DATABASE_URL_PROD never falls back to DATABASE_URL", async () => {
    const { code, output } = await runCli(["migrate", "--prod", "--yes"], {
      DATABASE_URL: "postgresql://nobody@localhost:1/unused",
      DATABASE_URL_PROD: ""
    })
    expect(code).toBe(1)
    expect(output).toContain("DATABASE_URL_PROD is not set")
  })
})

describe("local-only commands", () => {
  test.concurrent.each(LOCAL_ONLY)("%s refuses a non-local DATABASE_URL, even with --yes", async (command) => {
    const { code, output } = await runCli([command, "--yes"], { DATABASE_URL: fakeRemoteUrl, DATABASE_URL_PROD: "" })

    expect(code).toBe(1)
    expect(output).toContain("local-only")
    expect(output).toContain("db.invalid")
    expect(output).not.toContain("hunter2")
  })

  test.concurrent.each(LOCAL_ONLY)("%s refuses --prod", async (command) => {
    const { code, output } = await runCli([command, "--prod", "--yes"], {
      DATABASE_URL: "postgresql://nobody@localhost:1/unused",
      DATABASE_URL_PROD: fakeRemoteUrl
    })

    expect(code).toBe(1)
    expect(output).toContain("local-only")
  })

  test("the release image's entrypoint has no reset or seeds", async () => {
    const { code, output } = await runCli(
      ["seed-demo"],
      { DATABASE_URL: "postgresql://nobody@localhost:1/unused" },
      { entry: ["src/cli/index.ts"] }
    )
    expect(code).toBe(1)
    expect(output).toContain("not in this image")
  })
})

describe("usage", () => {
  test.concurrent.each([["seed-admin"], ["reference-data"], ["nonsense"]])(
    "rejects the unknown command %s",
    async (command) => {
      const { code, output } = await runCli([command], {})
      expect(code).toBe(1)
      expect(output).toContain("admin bootstrap --email")
    }
  )

  test("admin bootstrap needs an email and a name", async () => {
    const { code, output } = await runCli(["admin", "bootstrap", "--email", "person@example.test"], {
      DATABASE_URL: "postgresql://nobody@localhost:1/unused"
    })
    expect(code).toBe(1)
    expect(output).toContain("--name is required")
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
    runCli(args, { DATABASE_URL: t.url, DATABASE_URL_PROD: "", ...environment }, { entry })

  test("migrate applies pending migrations, needing only DATABASE_URL", async () => {
    await t.db.execute(sql`DROP SCHEMA "drizzle" CASCADE`)
    await t.db.execute(sql`DROP SCHEMA "public" CASCADE`)
    await t.db.execute(sql`CREATE SCHEMA "public"`)

    const { code, output } = await run(["migrate"], { BETTER_AUTH_SECRET: "", VAPID_PRIVATE_KEY: "" })

    expect(output).toContain("Migrations applied")
    expect(code).toBe(0)
    const status = await run(["status"])
    expect(status.output).toContain("up to date")
    expect(status.output).toContain("not configured")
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

    const invited = await run(
      ["admin", "bootstrap", "--email", "first@example.test", "--name", "First"],
      cliEnvironment.auth,
      entry
    )
    expect(invited.output).toContain("/api/auth/magic-link/verify?token=")
    expect(invited.code).toBe(0)

    const refused = await run(["admin", "recover", "--email", "nobody@example.test"], cliEnvironment.auth, entry)
    expect(refused.output).toContain("No account has that email")
    expect(refused.code).toBe(1)

    const status = await run(["status"], {}, entry)
    expect(status.output).toContain("up to date")

    const studio = await run(["studio"], {}, entry)
    expect(studio.output).toContain("not in this image")
    expect(studio.code).toBe(1)
  }, 90_000)
})

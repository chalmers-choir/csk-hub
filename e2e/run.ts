/**
 * Runs the Playwright journeys. Always start them through here (`bun run test:e2e`), never with
 * `playwright test` directly: this seeds the Users the journeys sign in as.
 *
 *   bun --env-file=.env run test:e2e [playwright args]   API + built web app on a disposable database
 *   bun run test:e2e --stack [playwright args]           the local Compose stack (deploy/local-stack.sh up)
 *
 * The default mode builds the web app into a temporary directory, creates and migrates a throwaway
 * database beside the local DATABASE_URL, seeds the fixture Users, starts Playwright (which starts
 * the API on that database and serves the web app, on E2E_PORT and E2E_API_PORT, or free ports when
 * those are taken) and drops the database afterwards. Real-time journeys need the local Redis
 * (REDIS_URL); they get a key prefix of their own.
 *
 * `--stack` seeds the fixture Users into the stack's own database (published on 127.0.0.1 by
 * compose.local.yml) and opens the stack's origin. Run it on a freshly reset stack: journeys may
 * expect to see only their own Users.
 */
import { randomBytes, randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { networkInterfaces, tmpdir } from "node:os"
import { basename, join, relative } from "node:path"
import { parseEnv } from "node:util"
import { createAuth } from "../apps/api/src/core/auth/create-auth"
import { withReleasedClaims } from "../apps/api/src/core/auth/oauth/client-claims"
import { createDb } from "../apps/api/src/core/db/client"
import { authMailer } from "../apps/api/src/core/email"
import { openTestDatabase } from "../apps/api/test/database"
import { E2E_API_PORT, E2E_OIDC_REDIRECT_URI, E2E_PORT, type E2EFixtures, type E2EUser, e2eWorkers } from "./fixtures"
import { seedUser, sessionHeaders, type UserOptions } from "./seed-users"

const args = process.argv.slice(2)
const stack = args.includes("--stack")
const playwrightArgs = args.filter((arg) => arg !== "--stack")
const workers = e2eWorkers(playwrightArgs, stack)
const results = join(import.meta.dir, "test-results")

type Target = {
  url: string
  origin: string
  /** The API's own BETTER_AUTH_SECRET: two-factor secrets are encrypted with it. */
  secret: string
  environment: Record<string, string | undefined>
  drop(): Promise<void>
}

/**
 * The preferred ports when they are free, otherwise ones the OS picks, so a server left over from
 * an interrupted run does not fail the next run. Ports set in the environment are kept as given.
 */
function freePorts(preferred: { port: number; fixed: boolean }[]) {
  type Server = ReturnType<typeof listen>
  const listen = (hostname: string, port: number) => Bun.listen({ hostname, port, socket: { data() {} } })
  // "localhost" may resolve to either family, so a free port is one free on both. Some containers have no IPv6.
  const hasIpv6 = Object.values(networkInterfaces()).some((addresses) => addresses?.some((a) => a.address === "::1"))
  const hold = (port: number): Server[] | undefined => {
    let v4: Server | undefined
    try {
      v4 = listen("127.0.0.1", port)
      return hasIpv6 ? [v4, listen("::1", v4.port)] : [v4]
    } catch {
      v4?.stop(true)
      return undefined
    }
  }
  const held: Server[] = []
  const ports = preferred.map(({ port, fixed }) => {
    if (fixed) return port
    for (let attempt = 0; attempt < 10; attempt++) {
      const servers = hold(attempt === 0 ? port : 0)
      if (servers) {
        held.push(...servers)
        return servers[0].port
      }
    }
    throw new Error("No free local port for the journeys.")
  })
  for (const server of held) server.stop(true)
  return ports
}

async function devTarget(): Promise<Target> {
  const secret = process.env.BETTER_AUTH_SECRET || "e2e-test-secret-0123456789abcdef"
  const database = await openTestDatabase(join(import.meta.dir, "../apps/api/drizzle"))
  if (!database) {
    console.error(
      "The journeys need a reachable local PostgreSQL (TEST_DATABASE_URL or DATABASE_URL): run them as " +
        "`bun --env-file=.env run test:e2e` with `docker compose -f deploy/compose.dev.yml up -d` running."
    )
    process.exit(1)
  }
  const [webPort, apiPort] = freePorts([
    { port: E2E_PORT, fixed: Boolean(process.env.E2E_PORT) },
    { port: E2E_API_PORT, fixed: Boolean(process.env.E2E_API_PORT) }
  ])
  return {
    url: database.url,
    origin: `http://localhost:${webPort}`,
    secret,
    environment: {
      E2E_PORT: String(webPort),
      E2E_API_PORT: String(apiPort),
      DATABASE_URL: database.url,
      BETTER_AUTH_SECRET: secret,
      MESSAGE_ENCRYPTION_KEYS: randomBytes(32).toString("hex"),
      ...(process.env.REDIS_URL ? { REDIS_KEY_PREFIX: `csk-e2e-${randomUUID().slice(0, 8)}` } : {})
    },
    drop: () => database.drop()
  }
}

function stackTarget(): Target {
  const file = process.env.STACK_ENV ?? join(import.meta.dir, "../deploy/local.env")
  const stackEnv = parseEnv(readFileSync(file, "utf8"))
  const { DB_PORT = "5434", POSTGRES_DB = "csk_hub", POSTGRES_PASSWORD, APP_ORIGIN, BETTER_AUTH_SECRET } = stackEnv
  if (!APP_ORIGIN || !POSTGRES_PASSWORD || !BETTER_AUTH_SECRET) {
    throw new Error(`${file} lacks APP_ORIGIN, POSTGRES_PASSWORD or BETTER_AUTH_SECRET.`)
  }
  return {
    url: `postgresql://csk_hub:${encodeURIComponent(POSTGRES_PASSWORD)}@127.0.0.1:${DB_PORT}/${encodeURIComponent(POSTGRES_DB)}?sslmode=disable`,
    origin: APP_ORIGIN,
    secret: BETTER_AUTH_SECRET,
    environment: {},
    drop: async () => {}
  }
}

/** Builds the web app apart from `apps/web/dist`, so a run leaves the developer's own build alone. */
function buildWeb(outDir: string) {
  return Bun.spawn(["bunx", "vite", "build", "--outDir", outDir, "--logLevel", "warn"], {
    cwd: join(import.meta.dir, "../apps/web"),
    stdio: ["ignore", "inherit", "inherit"]
  })
}

const target = stack ? stackTarget() : await devTarget()
let exitCode = 1
const runDir = mkdtempSync(join(tmpdir(), "csk-e2e-"))
const webDist = join(runDir, "web")
try {
  // Builds while the Users are seeded.
  const webBuild = stack ? undefined : buildWeb(webDist)
  const database = createDb(target.url)
  const auth = createAuth({
    database,
    baseURL: target.origin,
    requireEmailVerification: false,
    secret: target.secret,
    mailer: authMailer
  })
  function seed(name: string, handle: string, options?: UserOptions) {
    return seedUser(database, auth, name, handle, options)
  }

  async function seedSet(oidcClient: E2EFixtures["oidcClient"], admin: E2EUser): Promise<E2EFixtures> {
    return {
      alto: await seed("Alto Anna", "alto"),
      tenor: await seed("Tenor Tor", "tenor"),
      admin,
      writer: await seed("Writer Wilma", "writer"),
      reader: await seed("Reader Rolf", "reader"),
      author: await seed("Author Astrid", "author"),
      listener: await seed("Listener Lars", "listener"),
      organiser: await seed("Organiser Olga", "organiser"),
      singer: await seed("Singer Sixten", "singer"),
      conductor: await seed("Conductor Clara", "conductor"),
      oidcClient
    }
  }

  const firstAdmin = await seed("Admin Ada", "admin", { role: "admin" })
  const client = await auth.api.adminCreateOAuthClient({
    headers: await sessionHeaders(auth, firstAdmin),
    body: {
      client_name: "Journey app",
      redirect_uris: [E2E_OIDC_REDIRECT_URI],
      token_endpoint_auth_method: "client_secret_basic",
      grant_types: ["authorization_code"],
      response_types: ["code"],
      scope: "openid profile email",
      metadata: withReleasedClaims({}, [])
    }
  })
  const oidcClient = { clientId: client.client_id, name: "Journey app" }
  // One set per worker, seeded side by side; the OIDC client is only read, so they share it.
  const fixtures = await Promise.all(
    Array.from({ length: workers }, async (_, index) =>
      seedSet(oidcClient, index === 0 ? firstAdmin : await seed("Admin Ada", "admin", { role: "admin" }))
    )
  )
  await database.$client.end()
  if (webBuild && (await webBuild.exited) !== 0) throw new Error("The web app did not build.")
  const fixturesFile = join(runDir, "fixtures.json")
  writeFileSync(fixturesFile, JSON.stringify(fixtures))

  // On Bun, because Node.js does not load the TypeScript that @chalmers-choir/logging ships.
  const outputDir = join(results, basename(runDir))
  // Beside the output directory, which Playwright empties when it starts.
  const apiLog = `${outputDir}-api.log`
  mkdirSync(results, { recursive: true })
  const child = Bun.spawn(["bunx", "--bun", "playwright", "test", ...playwrightArgs], {
    stdio: ["inherit", "inherit", "inherit"],
    env: {
      ...process.env,
      ...target.environment,
      E2E_STACK: stack ? "1" : "",
      E2E_BASE_URL: target.origin,
      E2E_WEB_DIST: webDist,
      E2E_OUTPUT_DIR: outputDir,
      E2E_API_LOG: apiLog,
      PLAYWRIGHT_LAST_RUN_OUTPUT_FILE: process.env.PLAYWRIGHT_LAST_RUN_OUTPUT_FILE ?? join(results, ".last-run.json"),
      E2E_DATABASE_URL: target.url,
      E2E_AUTH_SECRET: target.secret,
      E2E_FIXTURES: fixturesFile,
      E2E_WORKERS: String(workers)
    }
  })
  exitCode = await child.exited
  if (exitCode !== 0 && !stack) console.error(`\nThe API's log of this run: ${relative(process.cwd(), apiLog)}`)
} finally {
  rmSync(runDir, { recursive: true, force: true })
  await target.drop()
}
process.exit(exitCode)

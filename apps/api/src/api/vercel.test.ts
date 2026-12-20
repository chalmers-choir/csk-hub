import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const repository = new URL("../../../..", import.meta.url).pathname
const config = await Bun.file(join(repository, "vercel.json")).json()
const packageJson = await Bun.file(join(repository, "package.json")).json()
const scripts = packageJson.scripts

/** The destination Vercel rewrites `path` to; a static file, matched first, is not modelled. */
function rewrite(path: string): string | undefined {
  return (config.rewrites as { source: string; destination: string }[]).find(({ source }) =>
    new RegExp(`^${source}$`).test(path)
  )?.destination
}

describe("vercel.json", () => {
  test.each(["/api", "/api/v1/me", "/api/auth/ok", "/.well-known/oauth-authorization-server/api/auth"])(
    "sends %s to the Function",
    (path) => {
      expect(rewrite(path)).toBe("/api/index")
    }
  )

  test.each(["/", "/login", "/events/123", "/api-guide"])("serves the SPA for %s", (path) => {
    expect(rewrite(path)).toBe("/index.html")
  })

  test.each(["/assets/missing.js", "/missing.png"])("leaves the missing file %s a 404", (path) => {
    expect(rewrite(path)).toBeUndefined()
  })

  test("bundles the API before it builds the web app", () => {
    expect(config.buildCommand).toBe("bun run vercel-build && bun run --cwd apps/web build")
    expect(scripts["vercel-build"]).toContain("apps/api/src/api/vercel.ts")
    expect(config.outputDirectory).toBe("apps/web/dist")
  })

  test("lets the Function hold an event stream and a delivery run, and pins its Node.js", () => {
    // The stream lasts four minutes, a delivery run 30 seconds after the response.
    expect(config.functions["api/index.mjs"].maxDuration).toBe(300)
    expect(packageJson.engines.node).toBe("24.x")
  })
})

describe("the Vercel Function", () => {
  const folder = mkdtempSync(join(tmpdir(), "csk-vercel-"))
  const bundle = join(folder, "vercel.mjs")
  afterAll(() => rmSync(folder, { recursive: true, force: true }))

  beforeAll(() => {
    const build = Bun.spawnSync(
      [
        process.execPath,
        "build",
        "apps/api/src/api/vercel.ts",
        "--target=node",
        "--external=pg-native",
        `--outfile=${bundle}`
      ],
      { cwd: repository, stdout: "pipe", stderr: "pipe" }
    )
    expect(build.exitCode).toBe(0)
  }, 60_000)

  /** Loads the bundle with a deployment's environment and sends it requests in that process. */
  function answers(environment: Record<string, string>, requests: { url: string; origin?: string }[]) {
    const program = `
      const { api } = await import(${JSON.stringify(bundle)})
      const out = []
      for (const { url, origin } of ${JSON.stringify(requests)}) {
        const init = origin ? { method: "POST", headers: { origin } } : {}
        const response = await api.fetch(new Request(url, init))
        out.push({ status: response.status, body: await response.json().catch(() => null) })
      }
      console.log("ANSWERS " + JSON.stringify(out))
      process.exit(0)`
    const run = Bun.spawnSync([process.execPath, "--no-env-file", "-e", program], {
      cwd: folder,
      env: {
        PATH: process.env.PATH ?? "",
        // Nothing here connects: these requests need neither the database nor a session.
        POSTGRES_URL: "postgresql://nobody@127.0.0.1:1/unused",
        BETTER_AUTH_SECRET: "vercel-test-secret-0123456789abcdef-0123",
        VAPID_PUBLIC_KEY: "",
        VAPID_PRIVATE_KEY: "",
        ...environment
      },
      stdout: "pipe",
      stderr: "pipe"
    })
    const line = run.stdout
      .toString()
      .split("\n")
      .find((line) => line.startsWith("ANSWERS "))
    return JSON.parse(line?.slice("ANSWERS ".length) ?? `null`) as { status: number; body: { issuer?: string } }[]
  }

  const deployment = "csk-hub-abc123-team.vercel.app"
  const branch = "csk-hub-git-change-team.vercel.app"
  const discovery = "/.well-known/oauth-authorization-server/api/auth"

  test("answers a preview on its deployment and branch hostnames, accepting writes from each", () => {
    const [onDeployment, onBranch, ownWrite, foreignWrite] = answers(
      { VERCEL_ENV: "preview", VERCEL_URL: deployment, VERCEL_BRANCH_URL: branch },
      [
        { url: `https://${deployment}${discovery}` },
        { url: `https://${branch}${discovery}` },
        { url: `https://${branch}/api/v1/nothing`, origin: `https://${branch}` },
        { url: `https://${branch}/api/v1/nothing`, origin: "https://attacker.invalid" }
      ]
    ) as [Answer, Answer, Answer, Answer]
    expect(onDeployment.body.issuer).toBe(`https://${deployment}/api/auth`)
    expect(onBranch.body.issuer).toBe(`https://${branch}/api/auth`)
    // Past the Origin check, to the API's own unknown-path answer.
    expect(ownWrite.status).toBe(404)
    expect(foreignWrite.status).toBe(403)
  })

  test("serves the event stream, which ends at once without real-time delivery", () => {
    const [stream] = answers({ VERCEL_ENV: "preview", VERCEL_URL: deployment }, [
      { url: `https://${deployment}/api/realtime/events` }
    ]) as [Answer]
    expect(stream.status).toBe(204)
  })

  test("holds production to BETTER_AUTH_URL, whatever host the request names", () => {
    const origin = "https://hub.invalid"
    const [allowed, refused] = answers({ VERCEL_ENV: "production", BETTER_AUTH_URL: origin }, [
      { url: `https://${deployment}/api/v1/nothing`, origin },
      { url: `https://${deployment}/api/v1/nothing`, origin: `https://${deployment}` }
    ]) as [Answer, Answer]
    expect(allowed.status).toBe(404)
    expect(refused.status).toBe(403)
  })
})

type Answer = { status: number; body: { issuer?: string } }

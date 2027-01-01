import { memoryStorage } from "@chalmers-choir/storage"
import { describe, expect, spyOn, test } from "bun:test"
import { captureLogs } from "@test/logs"
import { createAuth } from "@/core/auth"
import { AuthorizationDeniedError, type RequestAuthorization } from "@/core/authz/authorization"
import { evaluatePermission } from "@/core/authz/policy-registry"
import { getEnv } from "@/core/config/env"
import { createDb } from "@/core/db"
import { createFileStorage } from "@/core/storage"
import { type ApiHost, createRequestResolver } from "@/core/http"
import { logger } from "@/core/logging"
import { createTestMailer } from "@test/mailer"
import { createApi } from "./app"
import { getApiContract } from "./contract"

function authorizationFor(actor: RequestAuthorization["actor"]): RequestAuthorization {
  return {
    actor,
    can: (request) => evaluatePermission(actor, request),
    requirePermission: (request) => {
      if (!actor || !evaluatePermission(actor, request)) throw new AuthorizationDeniedError(request, actor)
      return actor
    }
  }
}

function resolvingTo(actor: RequestAuthorization["actor"], impersonatedBy: string | null = null) {
  return async () => ({
    authorization: authorizationFor(actor),
    impersonatedBy,
    sessionId: actor ? "session-1" : null,
    sessionUserId: actor?.userId ?? null
  })
}

const db = createDb(getEnv().DATABASE_URL)

const secret = "api-assembly-test-secret-0123456789abcdef"
const auth = createAuth({
  database: db,
  baseURL: "http://hub.test",
  requireEmailVerification: false,
  secret,
  mailer: createTestMailer().mailer
})

function apiWith(overrides: Partial<ApiHost> = {}, publicOrigin = "http://hub.test") {
  return createApi({
    storage: createFileStorage(db, memoryStorage()),
    auth,
    database: db,
    publicOrigin,
    connectBroker: null,
    scheduleDelivery: () => {},
    resolveRequest: createRequestResolver(auth, db),
    ...overrides
  })
}

describe("API assembly", () => {
  test("builds and exports its contract in a process without configuration", async () => {
    const child = Bun.spawn(
      [
        process.execPath,
        "--no-env-file",
        "-e",
        `const { getApiContract } = await import("./src/api/contract")
         const contract = getApiContract()
         console.log(contract.openapi, contract.paths["/api/v1/me"].get.operationId)`
      ],
      { cwd: new URL("../..", import.meta.url).pathname, env: { PATH: process.env.PATH ?? "" }, stderr: "pipe" }
    )
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited
    ])

    expect({ stdout: stdout.trim(), stderr, code }).toEqual({ stdout: "3.0.3 getCurrentActor", stderr: "", code: 0 })
    // It starts a process of its own, which other test files' processes can slow down on a small runner.
  }, 30_000)

  test("matches the committed contract", async () => {
    const committed = await Bun.file(new URL("../../openapi.json", import.meta.url)).json()

    // On failure, run `bun run api:generate` and commit the contract and client.
    expect(JSON.parse(JSON.stringify(getApiContract()))).toEqual(committed)
  })

  // The default validation hook answers any operation with a body or query 400 VALIDATION_FAILED.
  test("documents the validation failure on every operation that validates a body or query", () => {
    type Schema = { $ref?: string; anyOf?: Schema[]; oneOf?: Schema[] }
    type Operation = {
      operationId: string
      requestBody?: unknown
      parameters?: { in: string }[]
      responses: Record<string, { content?: { "application/json"?: { schema: Schema } } }>
    }
    const names = (schema: Schema | undefined): string[] =>
      schema ? [schema.$ref ?? "", ...[...(schema.anyOf ?? []), ...(schema.oneOf ?? [])].flatMap(names)] : []
    const contract = getApiContract() as unknown as {
      paths: Record<string, Record<string, Operation>>
    }
    const undocumented = Object.values(contract.paths)
      .flatMap((operations) => Object.values(operations))
      // The shared Ops and browser-report handlers validate their own bounded stream.
      .filter((operation) => !["runOpsStorageCleanup", "reportBrowserError"].includes(operation.operationId))
      .filter((operation) => operation.requestBody || operation.parameters?.some((p) => p.in === "query"))
      .filter(
        (operation) =>
          !names(operation.responses["400"]?.content?.["application/json"]?.schema).includes(
            "#/components/schemas/ValidationError"
          )
      )
      .map((operation) => operation.operationId)

    expect(undocumented).toEqual([])
    expect(
      contract.paths["/api/ops/maintenance/storage-cleanup"]?.post?.responses["400"]?.content?.["application/json"]
        ?.schema
    ).toMatchObject({
      properties: { code: { enum: expect.arrayContaining(["invalid-request"]) } },
      required: ["code"]
    })
  })

  test("documents the shared body limit on application writes and realtime acknowledgements", () => {
    const { paths } = getApiContract()
    const operations = Object.entries(paths)
      .filter(([path]) => path.startsWith("/api/v1/") || path === "/api/realtime/ack")
      .flatMap(([, path]) => [path.post, path.put, path.patch, path.delete])
      .filter((operation) => operation !== undefined)
    expect(operations.length).toBeGreaterThan(0)
    expect(
      operations.filter((operation) => !operation.responses[413]).map((operation) => operation.operationId)
    ).toEqual([])
  })

  test("documents the Origin refusal on every application write", () => {
    const { paths } = getApiContract()
    const operations = Object.entries(paths)
      .filter(([path]) => path.startsWith("/api/v1/"))
      .flatMap(([, path]) => [path.post, path.put, path.patch, path.delete])
      .filter((operation) => operation !== undefined)
    expect(operations.length).toBeGreaterThan(0)
    expect(
      operations.filter((operation) => !operation.responses[403]).map((operation) => operation.operationId)
    ).toEqual([])
  })

  test("delegates every auth URL to Better Auth unchanged", async () => {
    const seen: string[] = []
    const api = apiWith({
      auth: {
        ...auth,
        handler: async (request) => {
          seen.push(`${request.method} ${new URL(request.url).pathname} ${request.headers.get("cookie")}`)
          return new Response("from auth", { status: 299, headers: { "set-cookie": "better-auth.session_token=x" } })
        }
      }
    })

    const response = await api.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { cookie: "a=1" },
      body: "{}"
    })
    await api.request("/api/auth/get-session")

    expect(response.status).toBe(299)
    expect(await response.text()).toBe("from auth")
    expect(response.headers.get("set-cookie")).toBe("better-auth.session_token=x")
    expect(seen).toEqual(["POST /api/auth/sign-in/email a=1", "GET /api/auth/get-session null"])
  })

  test("answers a signed-out caller with a stable error code and no shared caching", async () => {
    const response = await apiWith({ resolveRequest: resolvingTo(null) }).request("/api/v1/me")

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ code: "UNAUTHENTICATED" })
    expect(response.headers.get("cache-control")).toBe("private, no-store")
  })

  test("returns the current actor's trusted facts, privately", async () => {
    const api = apiWith({ resolveRequest: resolvingTo({ userId: "user-1", isAdmin: true }, "admin-2") })

    const response = await api.request("/api/v1/me")

    expect(response.status).toBe(200)
    expect(response.headers.get("cache-control")).toBe("private, no-store")
    expect(await response.json()).toEqual({ userId: "user-1", isAdmin: true, impersonatedBy: "admin-2" })
  })

  test("reports health with the image's version, and 503 when the database doesn't answer", async () => {
    const answeringDatabase = { execute: async () => [] } as unknown as ApiHost["database"]
    const healthy = await apiWith({ database: answeringDatabase }).request("/api/health")
    expect(healthy.status).toBe(200)
    expect(healthy.headers.get("cache-control")).toBe("no-store")
    expect(await healthy.json()).toEqual({
      status: "ok",
      version: getEnv().APP_VERSION,
      environment: getEnv().ENVIRONMENT
    })

    const failingDatabase = {
      execute: async () => {
        throw new Error("connection refused")
      }
    } as unknown as ApiHost["database"]
    using logs = captureLogs()
    const unhealthy = await apiWith({ database: failingDatabase }).request("/api/health")
    expect(unhealthy.status).toBe(503)
    expect(await unhealthy.json()).toEqual({
      status: "unavailable",
      version: getEnv().APP_VERSION,
      environment: getEnv().ENVIRONMENT
    })

    const hangingDatabase = { execute: () => new Promise(() => {}) } as unknown as ApiHost["database"]
    expect((await apiWith({ database: hangingDatabase }).request("/api/health")).status).toBe(503)
    expect(logs.error.mock.calls).toEqual([
      ["health.failed", { err: expect.objectContaining({ message: "connection refused" }) }],
      ["health.failed", { err: expect.objectContaining({ message: "No answer within 3000 ms" }) }]
    ])
  })

  test("reports only bounded, same-origin browser errors without resolving a session", async () => {
    using logs = captureLogs()
    const api = apiWith(
      {
        resolveRequest: async () => {
          throw new Error("A diagnostic report must not resolve a session")
        }
      },
      "https://hub.example"
    )
    const report = { kind: "TypeError", asset: 123, line: 4, column: 5 }
    function send(body: string, headers: Record<string, string> = {}) {
      return api.request("http://api:3101/api/browser-errors", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body
      })
    }
    const origin = { Origin: "https://hub.example" }
    expect((await send(JSON.stringify(report))).status).toBe(403)
    expect((await send(JSON.stringify(report), { Origin: "https://other.example" })).status).toBe(403)
    expect((await send(JSON.stringify(report), { ...origin, "Sec-Fetch-Site": "cross-site" })).status).toBe(403)
    expect((await send(JSON.stringify(report), { ...origin, "Content-Type": "text/plain" })).status).toBe(415)
    expect((await send("{", origin)).status).toBe(400)
    expect((await send(JSON.stringify({ ...report, message: "sensitive-fixture@example.test" }), origin)).status).toBe(
      400
    )
    expect(
      (await send(JSON.stringify({ ...report, asset: "https://hub.example/private?token=fixture" }), origin)).status
    ).toBe(400)
    expect((await send(JSON.stringify({ kind: "Error", line: 1 }), origin)).status).toBe(400)
    expect((await send("x".repeat(1025), origin)).status).toBe(413)
    expect(logs.error.mock.calls).toEqual([])

    const response = await send(JSON.stringify(report), origin)
    expect(response.status).toBe(204)
    expect(response.headers.get("Cache-Control")).toBe("no-store")
    expect(await response.text()).toBe("")
    expect(logs.error.mock.calls).toEqual([["browser.error", report]])
    expect((await api.request("/api/browser-errors")).status).toBe(404)
  })

  test("answers unknown API paths with a stable error code", async () => {
    for (const path of ["/api/v1/does-not-exist", "/api/unknown"]) {
      const response = await apiWith().request(path)

      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ code: "NOT_FOUND" })
    }
  })

  test("hides unexpected failures behind a stable error code", async () => {
    const api = apiWith({
      resolveRequest: async () => {
        throw new Error("database password in this message")
      }
    })

    const log = spyOn(logger, "error").mockImplementation(() => {})
    try {
      const response = await api.request("/api/v1/me")

      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({ code: "INTERNAL" })
      expect(log).toHaveBeenCalledWith("request.failed", { err: expect.any(Error) })
      expect(response.headers.get("x-request-id")).toBeTruthy()
    } finally {
      log.mockRestore()
    }
  })

  test("answers malformed JSON with a validation error and no unhandled-error log", async () => {
    const log = spyOn(logger, "error").mockImplementation(() => {})
    try {
      // A member: the route admits its caller before it reads the body.
      const api = apiWith({ resolveRequest: resolvingTo({ userId: "user-1", isAdmin: false }) })
      const response = await api.request("http://hub.test/api/v1/account/locale", {
        method: "PUT",
        headers: { origin: "http://hub.test", "content-type": "application/json" },
        body: "{"
      })

      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ code: "VALIDATION_FAILED", issues: [] })
      expect(log).not.toHaveBeenCalled()
    } finally {
      log.mockRestore()
    }
  })

  test("accepts writes only from the configured public origin", async () => {
    const api = apiWith()
    function write(origin?: string) {
      return api.request("http://hub.test/api/v1/does-not-exist", {
        method: "POST",
        headers: origin ? { origin } : {}
      })
    }

    expect((await write("http://hub.test")).status).toBe(404)
    expect((await write()).status).toBe(403)
    expect((await write("https://attacker.example")).status).toBe(403)
  })

  test("refuses request bodies over the 1 MiB application limit", async () => {
    const api = apiWith()
    function write(path: string, bytes: number) {
      return api.request(`http://hub.test${path}`, {
        method: "POST",
        headers: { origin: "http://hub.test", "content-type": "application/json" },
        body: "x".repeat(bytes)
      })
    }

    expect((await write("/api/v1/does-not-exist", 1024 * 1024)).status).toBe(404)
    const tooLarge = await write("/api/v1/does-not-exist", 1024 * 1024 + 1)
    expect(tooLarge.status).toBe(413)
    expect(await tooLarge.json()).toEqual({ code: "PAYLOAD_TOO_LARGE" })
    expect((await write("/api/realtime/ack", 1024 * 1024 + 1)).status).toBe(413)
  })

  test("behind the proxy, accepts writes only from the configured public origin", async () => {
    // The web server reaches the API by service name and forwards the browser's public Origin.
    const api = apiWith({}, "https://hub.example")
    function write(origin: string) {
      return api.request("http://api:3101/api/v1/does-not-exist", { method: "POST", headers: { origin } })
    }

    expect((await write("https://hub.example")).status).toBe(404)
    expect((await write("http://api:3101")).status).toBe(403)
    expect((await write("https://hub.example.evil")).status).toBe(403)
  })
})

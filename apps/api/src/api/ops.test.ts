import { expect, spyOn, test } from "bun:test"
import { CheckError, checkReuseMs, createCheckRunner } from "@chalmers-choir/maintenance/checks"
import { diagnosticResult } from "@chalmers-choir/maintenance/diagnostics"
import { applicationRuntime } from "@chalmers-choir/runtime"
import { createApi } from "./app"
import { memoryStorage } from "@chalmers-choir/storage"
import { createDb } from "@/core/db"
import { getEnv } from "@/core/config/env"
import { logger } from "@/core/logging"
import { createAuth } from "@/core/auth"
import { createFileStorage, type ManagedStorage } from "@/core/storage"
import { createTestMailer } from "@test/mailer"
import type { OpsReceiver } from "@/core/ops/receiver"
import { diagnosticReader } from "@/core/ops/storage-diagnostics"
import { createOpsReceiver } from "@/core/ops/receiver"

const resource = "https://staging-portal.chalmerssangkor.se"
const issuer = "https://staging-portal.chalmerssangkor.se/api/auth"
const clientId = "fixture-ops-service"
const scope = "api:csk-hub.diagnostics.read"
const cleanupScope = "api:csk-hub.maintenance.storage-cleanup.run"
const runtime = applicationRuntime("csk-hub", {
  NODE_ENV: "production",
  ENVIRONMENT: "staging",
  APP_ORIGIN: resource,
  APP_VERSION: "1.2.3"
})
const db = createDb(getEnv().DATABASE_URL)
const auth = createAuth({
  database: db,
  baseURL: resource,
  secret: "ops-fixture-secret-0123456789abcdef",
  mailer: createTestMailer().mailer
})
function createFixtureApi(ops: OpsReceiver | undefined, onMember: () => void) {
  return createApi({
    auth,
    ops,
    database: db,
    storage: createFileStorage(db, memoryStorage()),
    publicOrigin: resource,
    connectBroker: null,
    scheduleDelivery: () => {},
    resolveRequest: async () => {
      onMember()
      throw Error("Unexpected browser session resolution")
    }
  })
}
const providerKeys = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
  true,
  ["sign", "verify"]
)
const jwk = {
  ...(await crypto.subtle.exportKey("jwk", providerKeys.publicKey)),
  kid: "fixture",
  alg: "RS256",
  use: "sig"
}
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")

async function bearer(changes: Record<string, unknown> = {}) {
  const iat = Math.floor(Date.now() / 1000)
  const message = `${encode({ alg: "RS256", typ: "at+jwt", kid: "fixture" })}.${encode({
    iss: issuer,
    aud: resource,
    sub: clientId,
    client_id: clientId,
    scope,
    iat,
    exp: iat + 300,
    jti: crypto.randomUUID(),
    ...changes
  })}`
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    providerKeys.privateKey,
    new TextEncoder().encode(message)
  )
  return `Bearer ${message}.${Buffer.from(signature).toString("base64url")}`
}

async function provider(url: string) {
  if (url === `${issuer}/.well-known/openid-configuration`) return Response.json({ issuer, jwks_uri: `${issuer}/keys` })
  if (url === `${issuer}/keys`) return Response.json({ keys: [jwk] })
  throw Error("Unexpected fixture URL")
}

const database = {
  cutoff: "2026-12-29T00:00:00Z",
  live: 2,
  nonLive: 3,
  awaitingEligibility: 1,
  eligible: 1,
  retryDeferred: 1
}
const totals = {
  total: { count: 4, bytes: 10 },
  live: { count: 1, bytes: 1 },
  nonLive: { count: 1, bytes: 2 },
  unmatched: { count: 1, bytes: 3 },
  unmanaged: { count: 1, bytes: 4 }
}
type Snapshot = Awaited<ReturnType<ManagedStorage["diagnostics"]>>

function fixture({
  cleanup = async () => ({ deleted: 2, failed: 1 }),
  partial = false,
  unavailable = false,
  fetch = provider
}: {
  cleanup?: () => Promise<{ deleted: number; failed: number }>
  partial?: boolean
  unavailable?: boolean
  fetch?: typeof provider
} = {}) {
  let memberAuthCalls = 0
  let scanCalls = 0
  let countCalls = 0
  let checkCalls = 0
  let cleanupCalls = 0
  const checks = createCheckRunner([
    {
      feature: "database",
      run: async () => {
        checkCalls++
      },
      reuseMs: checkReuseMs
    },
    { feature: "storage" },
    {
      feature: "hub-sign-in",
      run: async () => {
        throw new CheckError("private-provider-reason")
      }
    }
  ])
  const ops = createOpsReceiver(
    runtime,
    checks,
    {
      async cleanup() {
        cleanupCalls++
        return cleanup()
      },
      async diagnostics({ scanInventory = false } = {}): Promise<Snapshot> {
        if (!scanInventory) {
          countCalls++
          return { database, inventory: { status: "not-requested" } }
        }
        scanCalls++
        return {
          database,
          inventory: unavailable
            ? { status: "unavailable" }
            : partial
              ? { status: "partial", reason: "limit", ...totals }
              : { status: "complete", ...totals }
        }
      }
    },
    fetch
  )
  const app = createFixtureApi(ops, () => {
    memberAuthCalls++
  })
  return {
    app,
    cleanupCalls: () => cleanupCalls,
    calls: () => ({ memberAuthCalls, scanCalls, countCalls, checkCalls })
  }
}

async function read(
  app: ReturnType<typeof createApi>,
  path: string,
  authorization?: string,
  options: RequestInit = {}
) {
  const headers = new Headers(options.headers)
  if (authorization) headers.set("Authorization", authorization)
  const response = await app.request(`${resource}/api/ops/${path}`, { ...options, headers })
  expect(response.headers.get("Cache-Control")).toBe("no-store")
  return { status: response.status, body: await response.json() }
}

test("disabled Ops routes fail closed even for an authenticated member", async () => {
  let memberCalls = 0
  const app = createFixtureApi(undefined, () => {
    memberCalls++
  })
  expect(
    await read(app, "feature-health", undefined, { headers: { Cookie: "better-auth.session_token=fixture" } })
  ).toEqual({
    status: 503,
    body: { code: "diagnostics_disabled" }
  })
  expect(memberCalls).toBe(0)
  const storage = createFileStorage(db, memoryStorage())
  const wrongApp = applicationRuntime("csk-bookie", {
    NODE_ENV: "production",
    ENVIRONMENT: "staging",
    APP_ORIGIN: "https://staging-bookie.chalmerssangkor.se",
    APP_VERSION: "1.2.3"
  })
  expect(createOpsReceiver(wrongApp, createCheckRunner([]), storage)).toBeUndefined()
  const local = applicationRuntime("csk-hub", { NODE_ENV: "development" })
  expect(createOpsReceiver(local, createCheckRunner([]), storage)).toBeUndefined()
  const disposable = applicationRuntime(
    "csk-hub",
    { NODE_ENV: "production", ENVIRONMENT: "test", APP_ORIGIN: "http://localhost:3000" },
    { disposable: true }
  )
  expect(createOpsReceiver(disposable, createCheckRunner([]), storage)).toBeUndefined()
})

test("binds both Ops scopes to the Hub issuer and audience in each hosted tier", async () => {
  const storage = createFileStorage(db, memoryStorage())
  for (const [environment, origin] of [
    ["development", "https://dev-portal.chalmerssangkor.se"],
    ["staging", "https://staging-portal.chalmerssangkor.se"],
    ["production", "https://portal.chalmerssangkor.se"]
  ] as const) {
    const runtime = applicationRuntime("csk-hub", {
      NODE_ENV: "production",
      ENVIRONMENT: environment,
      APP_ORIGIN: origin,
      APP_VERSION: "1.2.3"
    })
    const fixtureIssuer = `${origin}/api/auth`
    const receiver = createOpsReceiver(runtime, createCheckRunner([]), storage, async (url) => {
      if (url === `${fixtureIssuer}/.well-known/openid-configuration`)
        return Response.json({ issuer: fixtureIssuer, jwks_uri: `${fixtureIssuer}/keys` })
      if (url === `${fixtureIssuer}/keys`) return Response.json({ keys: [jwk] })
      throw Error("Unexpected fixture URL")
    })
    if (!receiver) throw Error("Expected hosted Ops receiver")
    const claims = { iss: fixtureIssuer, aud: origin }
    expect(await receiver.verify(await bearer(claims))).toEqual({ clientId })
    expect(await receiver.verifyStorageCleanup(await bearer({ ...claims, scope: cleanupScope }))).toEqual({ clientId })
    await expect(receiver.verifyStorageCleanup(await bearer(claims))).rejects.toMatchObject({
      code: "insufficient_scope"
    })
    await expect(receiver.verify(await bearer({ ...claims, aud: "https://wrong.example.test" }))).rejects.toMatchObject(
      {
        code: "invalid_token"
      }
    )
  }
})

test("verifies the machine bearer for every endpoint, not a browser cookie or delegated user", async () => {
  const { app, calls } = fixture()
  for (const path of ["feature-health", "diagnostics", "diagnostics/storage", "diagnostics/storage-inventory"]) {
    expect(
      (await read(app, path, undefined, { headers: { Cookie: "__Host-better-auth.session_token=admin-fixture" } }))
        .status
    ).toBe(401)
    expect((await read(app, path, "Bearer invalid")).status).toBe(401)
  }
  const invalid = [
    { sub: "wrong-client", client_id: clientId },
    { sub: clientId, client_id: undefined },
    { sub: clientId, client_id: clientId, azp: "different-client" },
    { aud: "https://portal.chalmerssangkor.se" },
    { iss: "https://portal.chalmerssangkor.se/api/auth" },
    { sub: "user", act: { sub: clientId }, sid: "fixture-session" },
    { exp: 1 }
  ]
  for (const claims of invalid) expect((await read(app, "diagnostics/storage", await bearer(claims))).status).toBe(401)
  expect(await read(app, "diagnostics/storage", await bearer({ scope: "api:csk-hub.other.read" }))).toEqual({
    status: 403,
    body: { code: "insufficient_scope" }
  })
  expect(calls()).toEqual({ memberAuthCalls: 0, scanCalls: 0, countCalls: 0, checkCalls: 0 })

  const unavailable = fixture({
    fetch: async () => {
      throw Error("private-provider-reason")
    }
  })
  expect(await read(unavailable.app, "feature-health", await bearer())).toEqual({
    status: 503,
    body: { code: "hub_unavailable" }
  })
})

test("accepts any verified machine identity granted the exact diagnostics scope", async () => {
  const { app, calls } = fixture()
  for (const id of [clientId, "second-authorized-machine"]) {
    const authorization = await bearer({ sub: id, client_id: id })
    expect((await read(app, "feature-health", authorization)).status).toBe(200)
    expect((await read(app, "diagnostics/storage", authorization)).status).toBe(200)
  }
  const denied = await bearer({
    sub: "second-authorized-machine",
    client_id: "second-authorized-machine",
    scope: "api:csk-hub.other.read"
  })
  expect((await read(app, "diagnostics/storage", denied)).status).toBe(403)
  expect(calls().memberAuthCalls).toBe(0)
})

test("observes existing feature checks and returns only explicit read-only descriptors", async () => {
  const { app, calls } = fixture()
  const authorization = await bearer()
  const feature = await read(app, "feature-health", authorization)
  expect(feature.status).toBe(200)
  expect(feature.body).toMatchObject({
    runtime: runtime.public,
    checks: [
      { feature: "database", state: "ok", checkedAt: expect.any(String), reuseMs: checkReuseMs },
      { feature: "storage", state: "off", checkedAt: expect.any(String), reuseMs: 0 },
      { feature: "hub-sign-in", state: "failed", reason: "error", checkedAt: expect.any(String), reuseMs: 0 }
    ]
  })
  expect(JSON.stringify(feature.body)).not.toContain("private-provider-reason")
  const repeated = await read(app, "feature-health", authorization)
  expect(repeated.body.checks[0]).toEqual(feature.body.checks[0])
  expect(calls().checkCalls).toBe(1)
  const catalogue = await read(app, "diagnostics", authorization)
  expect(catalogue.status).toBe(200)
  expect(catalogue.body.runtime).toEqual(runtime.public)
  expect(catalogue.body.diagnostics.map(({ id }: { id: string }) => id)).toEqual(["storage", "storage-inventory"])
  for (const entry of catalogue.body.diagnostics)
    expect(entry).toMatchObject({
      effect: "read",
      environments: ["development", "staging", "production"],
      parameters: []
    })
  expect(await read(app, "diagnostics/cleanup", authorization)).toEqual({ status: 404, body: { code: "not_found" } })
  expect(await read(app, "diagnostics/storage", authorization, { method: "POST" })).toEqual({
    status: 405,
    body: { code: "method_not_allowed" }
  })
  expect(calls()).toEqual({ memberAuthCalls: 0, scanCalls: 0, countCalls: 0, checkCalls: 1 })
})

test("storage counts are independent of inventory and repeated inventory requests share one scan", async () => {
  const { app, calls } = fixture()
  const authorization = await bearer()
  expect(await read(app, "diagnostics/storage", authorization)).toMatchObject({
    status: 200,
    body: {
      runtime: runtime.public,
      result: {
        state: "ok",
        checkedAt: expect.any(String),
        values: {
          cutoffMs: Date.parse(database.cutoff),
          liveCount: 2,
          nonLiveCount: 3,
          awaitingEligibilityCount: 1,
          eligibleCount: 1,
          retryDeferredCount: 1
        }
      }
    }
  })
  expect(calls().scanCalls).toBe(0)
  const results = await Promise.all([
    read(app, "diagnostics/storage-inventory", authorization),
    read(app, "diagnostics/storage-inventory", authorization)
  ])
  expect(calls().scanCalls).toBe(1)
  expect(results[0]).toEqual(results[1])
  expect(results[0]).toMatchObject({
    status: 200,
    body: {
      result: {
        state: "ok",
        values: {
          inventoryComplete: true,
          totalCount: 4,
          totalBytes: 10,
          observedCount: 4,
          observedBytes: 10,
          observedLiveCount: 1,
          observedLiveBytes: 1,
          observedNonLiveCount: 1,
          observedNonLiveBytes: 2,
          observedUnmatchedCount: 1,
          observedUnmatchedBytes: 3,
          observedUnmanagedCount: 1,
          observedUnmanagedBytes: 4
        }
      }
    }
  })
  const partial = fixture({ partial: true })
  expect(await read(partial.app, "diagnostics/storage-inventory", authorization)).toMatchObject({
    status: 200,
    body: {
      result: {
        state: "partial",
        values: { inventoryComplete: false, totalCount: null, totalBytes: null, observedCount: 4, observedBytes: 10 }
      }
    }
  })
  const unavailable = fixture({ unavailable: true })
  const reply = await read(unavailable.app, "diagnostics/storage-inventory", authorization)
  expect(reply).toMatchObject({
    status: 200,
    body: { result: { state: "unavailable", checkedAt: expect.any(String) } }
  })
  expect(reply.body.result.values).toBeUndefined()
})

test("a deadline does not allow a second scan while the old provider is still stuck", async () => {
  const work = Promise.withResolvers<ReturnType<typeof diagnosticResult>>()
  let calls = 0
  const read = diagnosticReader(
    () => {
      calls++
      return work.promise
    },
    { ttlMs: 0, timeoutMs: 5 }
  )
  expect((await read()).state).toBe("unavailable")
  expect((await read()).state).toBe("unavailable")
  expect(calls).toBe(1)
  work.resolve(diagnosticResult({ totalCount: 1 }))
  await Bun.sleep(1)
  expect((await read()).state).toBe("ok")
  expect(calls).toBe(2)
})

test("catalog and cleanup use separate exact machine scopes, without browser sessions or arbitrary commands", async () => {
  const { app, calls, cleanupCalls } = fixture()
  const readToken = await bearer()
  const writeToken = await bearer({ scope: cleanupScope })
  const path = "maintenance/storage-cleanup"
  const body = { requestId: crypto.randomUUID(), expectedVersion: runtime.version, actorId: "github:123" }
  const request = (authorization?: string, input: unknown = body) =>
    read(app, path, authorization, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: "better-auth.session_token=member" },
      body: JSON.stringify(input)
    })
  expect(await read(app, "maintenance", readToken)).toMatchObject({
    status: 200,
    body: {
      runtime: runtime.public,
      commands: [
        { id: "storage-cleanup", effect: "write", destructive: true, parameters: [], metricKeys: ["deleted", "failed"] }
      ]
    }
  })
  expect((await read(app, "maintenance", writeToken)).status).toBe(403)
  expect((await request()).status).toBe(401)
  expect((await request(readToken)).status).toBe(403)
  expect((await request(await bearer({ scope: cleanupScope, sub: "user", sid: "session" }))).status).toBe(401)
  expect((await request(await bearer({ scope: cleanupScope, aud: "https://portal.chalmerssangkor.se" }))).status).toBe(
    401
  )
  expect(await request(writeToken, { ...body, clientId: "forged" })).toEqual({
    status: 400,
    body: { code: "invalid-request" }
  })
  expect((await request(writeToken, { ...body, actorId: "not-an-operator" })).status).toBe(400)
  expect((await request(writeToken, { ...body, expectedVersion: "0.0.0" })).status).toBe(409)
  expect((await request(writeToken, { ...body, actorId: "x".repeat(3000) })).status).toBe(400)
  expect((await read(app, "maintenance/migrate", writeToken, { method: "POST" })).status).toBe(405)
  expect((await read(app, path, writeToken)).status).toBe(405)
  expect(cleanupCalls()).toBe(0)
  const audit = spyOn(logger, "audit").mockImplementation(() => {})
  try {
    const result = await request(writeToken)
    expect(result).toMatchObject({
      status: 200,
      body: {
        runtime: runtime.public,
        commandId: "storage-cleanup",
        requestId: body.requestId,
        outcome: "partial",
        values: { deleted: 2, failed: 1 }
      }
    })
    expect(await request(writeToken)).toEqual(result)
    expect((await request(writeToken, { ...body, actorId: "github:456" })).status).toBe(409)
    expect(cleanupCalls()).toBe(1)
    expect(calls().memberAuthCalls).toBe(0)
    expect(audit.mock.calls).toEqual([
      [
        "maintenance.remote",
        expect.objectContaining({
          phase: "started",
          verifiedServiceId: clientId,
          assertedActorId: body.actorId,
          requestId: body.requestId
        })
      ],
      [
        "maintenance.remote",
        expect.objectContaining({
          phase: "reported",
          outcome: "partial",
          verifiedServiceId: clientId,
          assertedActorId: body.actorId,
          requestId: body.requestId
        })
      ]
    ])
    audit.mockImplementation(() => {
      throw Error("audit unavailable")
    })
    expect((await request(writeToken, { ...body, requestId: crypto.randomUUID() })).status).toBe(503)
    expect(cleanupCalls()).toBe(1)
  } finally {
    audit.mockRestore()
  }
})

import { createServiceVerifier } from "@chalmers-choir/api"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { cookieHeader, createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { eq } from "drizzle-orm"
import { runCli } from "@/cli/test-support"
import { getEnv } from "@/core/config/env"
import { oauthClient, oauthResource } from "@/core/db/schema/auth"
import { accountId } from "./accounts"
import { seedDemo } from "./demo"
import { manageNotificationsScope, notifyingApplications } from "@/features/applications/notifying-applications"
import { parsePortfolioServiceClients, type PortfolioServiceClients } from "./portfolio-service-clients"
import { parseSignInClients } from "./sign-in-clients"

const database = await createTestDatabase()
afterAll(() => database?.drop())
const origin = "https://dev-portal.chalmerssangkor.se"
const scope = "api:csk-hub.members.avatar.read"
const accessScope = "api:csk-hub.access.read"
const notificationsScope = "api:csk-hub.notifications.klokkylen.manage"
const klokkylenScopes = [accessScope, notificationsScope]
const password = "only-for-this-test"
const login = "klokkylen,https://dev-klokkylen.chalmerssangkor.se,fixture-login-id,fixture-login-secret"
const clients = {
  "csk-hub": { clientId: "fixture-hub-service-id", clientSecret: "fixture-hub-service-secret" },
  klokkylen: { clientId: "fixture-klok-service-id", clientSecret: "fixture-klok-service-secret" },
  utantill: { clientId: "fixture-utantill-service-id", clientSecret: "fixture-utantill-service-secret" },
  "chalmers-sangkor": { clientId: "fixture-website-service-id", clientSecret: "fixture-website-service-secret" }
} satisfies PortfolioServiceClients
const demo = { password, signInClients: parseSignInClients(login), portfolioServiceClients: clients }

describe("portfolio service seed settings", () => {
  test("allow missing and explicitly partial maps, but refuse unknown keys and invalid credentials without leaking values", () => {
    expect(parsePortfolioServiceClients(undefined)).toBeUndefined()
    expect(parsePortfolioServiceClients(JSON.stringify({ klokkylen: clients.klokkylen }))).toEqual({
      klokkylen: clients.klokkylen
    })
    for (const invalid of [
      { wrong: clients.klokkylen },
      { klokkylen: { clientId: "PRIVATE-KEY" } },
      { klokkylen: { clientId: "PRIVATE-KEY", clientSecret: "bad secret" } }
    ]) {
      const parse = () => parsePortfolioServiceClients(JSON.stringify(invalid))
      expect(parse).toThrow("Invalid DEMO_SERVICE_CLIENTS")
      expect(parse).not.toThrow("PRIVATE-KEY")
    }
  })
})

describeWithDatabase("portfolio service clients on shared DEV", database, (t) => {
  const hub: ReturnType<typeof createApiHarness> = createApiHarness(t, {
    origin,
    override: (host) => ({
      ...host,
      verifyService: (scope, authorization) =>
        createServiceVerifier(
          { issuer: `${origin}/api/auth`, resource: origin, scope },
          { fetch: async (url, init) => hub.api.request(url, init) }
        )(authorization)
    })
  })
  beforeAll(async () => {
    const result = await runCli(
      [],
      {
        NODE_ENV: "production",
        ENVIRONMENT: "development",
        APP_ORIGIN: origin,
        APP_VERSION: "fixture",
        DATABASE_URL: t.url,
        DEMO_PASSWORD: password,
        DEMO_SIGN_IN_CLIENTS: login,
        DEMO_SERVICE_CLIENTS: JSON.stringify(clients)
      },
      { entry: ["scripts/dev/seeds/shared-dev.ts"] }
    )
    expect(result.output).toContain("Added 5 accounts, 100 singers and 5 clients.")
    for (const pair of Object.values(clients)) expect(result.output).not.toContain(pair.clientSecret)
    expect(result.code).toBe(0)
  }, 30_000)

  const issue = (client: NonNullable<PortfolioServiceClients[keyof PortfolioServiceClients]>, scope?: string) =>
    hub.request("/api/auth/oauth2/token", {
      body: new URLSearchParams({ grant_type: "client_credentials", resource: origin, ...(scope ? { scope } : {}) }),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`
      },
      origin: null
    })

  test("registers all API resources and grants only Klokkylen the notification workflow scopes", async () => {
    const resources = await t.db.select().from(oauthResource)
    expect(resources).toHaveLength(5)
    expect(resources.find((row) => row.identifier === origin)?.allowedScopes).toEqual([
      "api:csk-hub.diagnostics.read",
      "api:csk-hub.maintenance.storage-cleanup.run",
      scope,
      accessScope,
      ...notifyingApplications.map(manageNotificationsScope)
    ])
    expect(resources.find((row) => row.identifier === "https://dev.chalmerssangkor.se")?.allowedScopes).toContain(
      "api:website.revalidate"
    )
    const stored = await t.db.select().from(oauthClient)
    for (const [app, pair] of Object.entries(clients)) {
      expect(stored.find((row) => row.clientId === pair.clientId)).toMatchObject({
        id: `csk-seed-${app}-service-client`,
        clientSecret: createHash("sha256").update(pair.clientSecret).digest("base64url"),
        grantTypes: ["client_credentials"],
        scopes: [],
        clientCredentialsScopes: app === "klokkylen" ? klokkylenScopes : [],
        redirectUris: [],
        disabled: false,
        metadata: { csk: { releasedClaims: [] } }
      })
      expect((await issue(pair, scope)).ok).toBe(false)
      if (app !== "klokkylen") expect((await issue(pair)).ok).toBe(false)
      for (const wanted of klokkylenScopes) expect((await issue(pair, wanted)).ok).toBe(app === "klokkylen")
    }
  })

  test("the seeded Klokkylen client can read access and manage its own notification choices only", async () => {
    const pair = clients.klokkylen
    const bearer = async (wanted: string) => {
      const response = await issue(pair, wanted)
      expect(response.status).toBe(200)
      return `Bearer ${(await response.json()).access_token}`
    }
    const access = await bearer(accessScope)
    const notifications = await bearer(notificationsScope)
    const call = (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
      hub.request(`/api/v1${path}`, { ...init, origin: null, headers: { authorization: token } })
    const holders = await call("/access?app=klokkylen", access)
    expect(holders.status).toBe(200)
    const { items } = (await holders.json()) as { items: { userId: string; roles: string[] }[] }
    expect(items).toContainEqual({ userId: accountId("admin"), roles: ["klokkyl_admin"] })
    const choices = `/applications/klokkylen/notification-preferences/${accountId("admin")}`
    expect((await call(choices, notifications)).status).toBe(200)
    expect((await call(choices, notifications, { method: "PUT", body: { categories: { wish: true } } })).status).toBe(
      204
    )
    expect(await (await call(choices, notifications)).json()).toEqual({ categories: { wish: true } })
    const env = getEnv()
    const redisUrl = env.REDIS_URL
    try {
      // The harness queues locally and records wake-ups rather than sending a push.
      env.REDIS_URL = "redis://localhost:6379"
      const body = {
        userIds: [accountId("admin")],
        category: "wish",
        enabledByDefault: false,
        title: "Klokkylen",
        body: "A drink wish",
        path: "/admin?tab=wishes",
        idempotencyKey: crypto.randomUUID()
      }
      const response = await call("/applications/klokkylen/notifications", notifications, { body })
      expect(response.status).toBe(202)
      expect(await response.json()).toEqual({ queued: 1 })
      expect((await call("/applications/utantill/notifications", notifications, { body })).status).toBe(403)
    } finally {
      env.REDIS_URL = redisUrl
    }
    expect((await call(choices, access)).status).toBe(403)
    expect((await call("/access?app=klokkylen", notifications)).status).toBe(403)
    expect((await call(choices.replace("klokkylen", "utantill"), notifications)).status).toBe(403)
    for (const application of notifyingApplications.filter((application) => application !== "klokkylen")) {
      expect((await issue(pair, manageNotificationsScope(application))).ok).toBe(false)
    }
    expect(
      (await issue({ clientId: "fixture-login-id", clientSecret: "fixture-login-secret" }, notificationsScope)).ok
    ).toBe(false)
  })

  test("scope grants and deactivation on matching credentials survive reruns", async () => {
    const pair = clients.klokkylen
    const signIn = await hub.request("/api/auth/sign-in/email", { body: { email: "admin@example.com", password } })
    expect(signIn.ok).toBe(true)
    const cookie = cookieHeader(signIn)
    const body = {
      action: "edit",
      name: "Klokkylen service client (DEV)",
      clientId: pair.clientId,
      signIn: false,
      scopes: [],
      redirectUrls: [],
      claimGroups: [],
      clientCredentialsScopes: [scope]
    }
    expect((await hub.request("/api/v1/oidc-clients", { body, cookie })).ok).toBe(true)
    expect((await issue(pair, scope)).ok).toBe(true)
    expect((await issue(clients.utantill, scope)).ok).toBe(false)
    const granted = await t.db.select().from(oauthClient)
    expect(await seedDemo(t.db, demo)).toMatchObject({ clients: { created: 0 } })
    expect(await t.db.select().from(oauthClient)).toEqual(granted)
    expect((await issue(pair, scope)).ok).toBe(true)
    for (const wanted of klokkylenScopes) expect((await issue(pair, wanted)).ok).toBe(false)

    // Removing every grant must not be undone by a reseed either.
    expect(
      (await hub.request("/api/v1/oidc-clients", { body: { ...body, clientCredentialsScopes: [] }, cookie })).ok
    ).toBe(true)
    const ungranted = await t.db.select().from(oauthClient)
    expect(await seedDemo(t.db, demo)).toMatchObject({ clients: { created: 0 } })
    expect(await t.db.select().from(oauthClient)).toEqual(ungranted)
    for (const wanted of klokkylenScopes) expect((await issue(pair, wanted)).ok).toBe(false)
    expect(
      (
        await hub.request("/api/v1/oidc-clients", {
          cookie,
          body: { action: "disable", clientId: pair.clientId, disabled: true }
        })
      ).ok
    ).toBe(true)
    const before = await t.db.select().from(oauthClient)
    expect(await seedDemo(t.db, demo)).toMatchObject({ clients: { created: 0 } })
    expect(await t.db.select().from(oauthClient)).toEqual(before)
    expect((await issue(pair, scope)).ok).toBe(false)
  }, 30_000)

  test("credential mismatch or reuse with login, another seeded service, or existing rows fails without changes", async () => {
    const before = await t.db.select().from(oauthClient)
    for (const changed of [
      { ...clients, klokkylen: { ...clients.klokkylen, clientId: "fixture-login-id" } },
      { ...clients, klokkylen: { ...clients.klokkylen, clientSecret: clients.utantill.clientSecret } },
      { ...clients, klokkylen: { ...clients.klokkylen, clientSecret: "changed" } }
    ]) {
      await expect(seedDemo(t.db, { ...demo, portfolioServiceClients: changed })).rejects.toThrow(
        "conflicts with an existing"
      )
      expect(await t.db.select().from(oauthClient)).toEqual(before)
    }
    // Existing manually-created row is not silently claimed.
    await expect(
      t.db.transaction(async (tx) => {
        await tx.delete(oauthClient).where(eq(oauthClient.clientId, clients.utantill.clientId))
        await tx.insert(oauthClient).values({
          id: "manual-service",
          clientId: clients.utantill.clientId,
          redirectUris: [],
          grantTypes: ["client_credentials"]
        })
        const manual = await tx.select().from(oauthClient)
        await expect(seedDemo(tx, demo)).rejects.toThrow("conflicts with an existing utantill client")
        expect(await tx.select().from(oauthClient)).toEqual(manual)
        throw Error("roll back fixture")
      })
    ).rejects.toThrow("roll back fixture")
    expect(await t.db.select().from(oauthClient)).toEqual(before)
  }, 30_000)
})

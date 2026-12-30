import { expect, test, describe, beforeAll, afterAll } from "bun:test"
import { createServiceVerifier } from "@chalmers-choir/api"
import { createApiHarness, cookieHeader } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { createHash } from "node:crypto"
import { eq } from "drizzle-orm"
import { runCli } from "@/cli/test-support"
import { oauthClient, oauthResource } from "@/core/db/schema/auth"
import { seedDemo } from "./demo"
import { parseBookieServiceClient } from "./bookie-service-client"
import { parseOpsServiceClient } from "./ops-service-client"
import { parseSignInClients } from "./sign-in-clients"

const database = await createTestDatabase()
afterAll(() => database?.drop())
const origin = "https://dev-portal.chalmerssangkor.se"
const sites = {
  "csk-hub": origin,
  "csk-bookie": "https://dev-bookie.chalmerssangkor.se",
  utantill: "https://dev-utantill.chalmerssangkor.se",
  klokkylen: "https://dev-klokkylen.chalmerssangkor.se",
  "chalmers-sangkor": "https://dev.chalmerssangkor.se"
}
const targets = Object.entries(sites).map(([id, resource]) => ({
  resource,
  scope: `api:${id}.diagnostics.read`,
  maintenanceScope: `api:${id}.maintenance.storage-cleanup.run`
}))
const expectedGrants = targets.flatMap(({ scope, maintenanceScope }) => [scope, maintenanceScope])
const clientsSetting = Object.entries(sites)
  .filter(([id]) => id !== "csk-hub")
  .map(([id, url]) => `${id},${url},${id}-id,${id}-secret`)
  .join(" ")
const loginClients = parseSignInClients(clientsSetting)
const fixture = { clientId: "fixture-ops-id", clientSecret: "fixture-ops-secret" }
const bookieService = { clientId: "fixture-bookie-service-id", clientSecret: "fixture-bookie-service-secret" }
const demo = {
  password: "only-for-this-test",
  signInClients: loginClients,
  opsServiceClient: parseOpsServiceClient(JSON.stringify(fixture)),
  bookieServiceClient: parseBookieServiceClient(JSON.stringify(bookieService))
}

describeWithDatabase("DEV Ops service client seed", database, (t) => {
  const hub = createApiHarness(t, { origin })
  beforeAll(async () => {
    const result = await runCli(
      [],
      {
        NODE_ENV: "production",
        ENVIRONMENT: "development",
        APP_ORIGIN: origin,
        APP_VERSION: "seed-fixture",
        DATABASE_URL: t.url,
        DEMO_PASSWORD: demo.password,
        DEMO_SIGN_IN_CLIENTS: clientsSetting,
        DEMO_OPS_SERVICE_CLIENT: JSON.stringify(fixture),
        DEMO_BOOKIE_SERVICE_CLIENT: JSON.stringify(bookieService)
      },
      { entry: ["scripts/dev/seeds/shared-dev.ts"] }
    )
    expect(result.output).not.toContain(fixture.clientId)
    expect(result.output).not.toContain(fixture.clientSecret)
    expect(result.output).not.toContain(bookieService.clientSecret)
    expect(result.output).toContain("Added 5 accounts, 100 singers and 6 clients.")
    expect(result.code).toBe(0)
  }, 30_000)

  test("fresh seed registers exact Ops diagnostics and cleanup grants and a distinct Bookie service client", async () => {
    const [client] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, fixture.clientId))
    expect(client).toMatchObject({
      clientSecret: createHash("sha256").update(fixture.clientSecret).digest("base64url"),
      grantTypes: ["client_credentials"],
      scopes: [],
      redirectUris: [],
      disabled: false,
      metadata: { csk: { releasedClaims: [] } },
      clientCredentialsScopes: expectedGrants
    })
    const resources = await t.db.select().from(oauthResource)
    for (const { resource, scope, maintenanceScope } of targets) {
      const current = resources.find(({ identifier }) => identifier === resource)
      expect(current?.allowedScopes).toEqual(
        resource === sites["chalmers-sangkor"]
          ? ["api:website.revalidate", scope, maintenanceScope]
          : [scope, maintenanceScope]
      )
    }
    expect(await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, "csk-bookie-id"))).toMatchObject([
      { grantTypes: ["authorization_code"], clientCredentialsScopes: [] }
    ])
  })

  async function machineToken(resource: string, scope: string, client = fixture) {
    return hub.request("/api/auth/oauth2/token", {
      body: new URLSearchParams({ grant_type: "client_credentials", scope, resource }),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${client.clientId}:${client.clientSecret}`).toString("base64")}`
      },
      origin: null
    })
  }
  function verifier(resource: string, scope: string) {
    return createServiceVerifier(
      { issuer: `${origin}/api/auth`, resource, scope },
      { fetch: async (url, init) => hub.api.request(new Request(url, init)) }
    )
  }

  test("real Hub token issuance and shared receiver verification accept exactly the seeded audience and scope", async () => {
    for (const [index, { resource, scope, maintenanceScope }] of targets.entries()) {
      const issued = await machineToken(resource, scope)
      expect(issued.status).toBe(200)
      const { access_token: token } = await issued.json()
      const verified = await verifier(resource, scope)(`Bearer ${token}`)
      expect(verified).toMatchObject({ clientId: fixture.clientId })
      const other = targets[(index + 1) % targets.length]
      if (!other) throw new Error("Missing target fixture")
      await expect(verifier(other.resource, other.scope)(`Bearer ${token}`)).rejects.toThrow()
      await expect(verifier(resource, other.scope)(`Bearer ${token}`)).rejects.toThrow()
      expect((await machineToken(other.resource, scope)).status).toBe(400)
      const maintenance = await machineToken(resource, maintenanceScope)
      expect(maintenance.status).toBe(200)
      const { access_token: cleanupToken } = await maintenance.json()
      expect(await verifier(resource, maintenanceScope)(`Bearer ${cleanupToken}`)).toMatchObject({
        clientId: fixture.clientId
      })
      await expect(verifier(resource, scope)(`Bearer ${cleanupToken}`)).rejects.toThrow()
      expect((await machineToken(other.resource, maintenanceScope)).status).toBe(400)
    }
    expect((await machineToken(sites["chalmers-sangkor"], "api:website.revalidate")).status).toBe(400)
    expect((await machineToken(sites["csk-hub"], "openid")).status).toBe(400)
    expect(
      (await machineToken(sites["csk-hub"], "api:csk-hub.diagnostics.read", { ...fixture, clientSecret: "wrong" }))
        .status
    ).not.toBe(200)
    expect(
      (
        await machineToken(sites["chalmers-sangkor"], "api:website.revalidate", {
          clientId: "csk-bookie-id",
          clientSecret: "csk-bookie-secret"
        })
      ).status
    ).not.toBe(200)
    const service = await machineToken(sites["chalmers-sangkor"], "api:website.revalidate", bookieService)
    expect(service.status).toBe(200)
    const { access_token: token } = await service.json()
    expect(await verifier(sites["chalmers-sangkor"], "api:website.revalidate")(`Bearer ${token}`)).toMatchObject({
      clientId: bookieService.clientId
    })
  }, 30_000)

  test("Bookie login still authorizes and service client cannot run the authorization-code grant", async () => {
    const signedIn = await hub.request("/api/auth/sign-in/email", {
      body: { email: "admin@example.com", password: demo.password }
    })
    expect(signedIn.status).toBe(200)
    const cookie = cookieHeader(signedIn)
    const callback = `${sites["csk-bookie"]}/api/staff/hub/callback`
    const codeVerifier = "v".repeat(64)
    const authorize = await hub.request(
      `/api/auth/oauth2/authorize?${new URLSearchParams({
        client_id: "csk-bookie-id",
        redirect_uri: callback,
        response_type: "code",
        scope: "openid profile",
        state: "state",
        code_challenge: new Bun.CryptoHasher("sha256").update(codeVerifier).digest("base64url"),
        code_challenge_method: "S256"
      })}`,
      { cookie, headers: { accept: "text/html" } }
    )
    const returned = new URL(authorize.headers.get("location") ?? "", origin)
    expect(`${returned.origin}${returned.pathname}`).toBe(callback)
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      redirect_uri: callback,
      code: returned.searchParams.get("code") ?? "",
      code_verifier: codeVerifier
    })
    const exchange = (clientId: string, secret: string) =>
      hub.request("/api/auth/oauth2/token", {
        body,
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}`
        },
        origin: null
      })
    // Try the service identity while the legitimate login code is still unused.
    const blocked = await exchange(fixture.clientId, fixture.clientSecret)
    expect(blocked.status).not.toBe(200)
    const login = await exchange("csk-bookie-id", "csk-bookie-secret")
    expect(login.status).toBe(200)
  })

  test("rerun retains all existing rows; adding a missing scope preserves unrelated resource fields", async () => {
    const [website] = await t.db
      .select()
      .from(oauthResource)
      .where(eq(oauthResource.identifier, sites["chalmers-sangkor"]))
    if (!website) throw new Error("Missing seeded website resource")
    await t.db
      .update(oauthResource)
      .set({ name: "Existing website resource", allowedScopes: ["api:website.revalidate", "api:website.other"] })
      .where(eq(oauthResource.id, website.id))
    const before = await t.db.select().from(oauthClient)
    expect(await seedDemo(t.db, demo)).toMatchObject({ clients: { created: 0 } })
    const [updated] = await t.db.select().from(oauthResource).where(eq(oauthResource.id, website.id))
    expect(updated).toMatchObject({
      id: website.id,
      name: "Existing website resource",
      allowedScopes: [
        "api:website.revalidate",
        "api:website.other",
        "api:chalmers-sangkor.diagnostics.read",
        "api:chalmers-sangkor.maintenance.storage-cleanup.run"
      ]
    })
    const resources = await t.db.select().from(oauthResource)
    expect(await seedDemo(t.db, demo)).toMatchObject({ clients: { created: 0 } })
    expect(await t.db.select().from(oauthClient)).toEqual(before)
    expect(await t.db.select().from(oauthResource)).toEqual(resources)
  }, 30_000)

  test("incompatible credentials or manually registered client identity are refused without updates", async () => {
    const before = await t.db.select().from(oauthClient)
    const resources = await t.db.select().from(oauthResource)
    await expect(
      seedDemo(t.db, { ...demo, opsServiceClient: { ...fixture, clientSecret: "replacement-secret" } })
    ).rejects.toThrow("conflicts with an existing client")
    expect(await t.db.select().from(oauthClient)).toEqual(before)
    expect(await t.db.select().from(oauthResource)).toEqual(resources)
    await expect(
      t.db.transaction(async (tx) => {
        await tx.delete(oauthClient).where(eq(oauthClient.clientId, fixture.clientId))
        await tx.insert(oauthClient).values({
          id: "manually-created",
          clientId: fixture.clientId,
          redirectUris: [],
          grantTypes: ["client_credentials"]
        })
        const manuallyRegistered = await tx.select().from(oauthClient)
        await expect(seedDemo(tx, demo)).rejects.toThrow("conflicts with an existing client")
        expect(await tx.select().from(oauthClient)).toEqual(manuallyRegistered)
        throw new Error("rollback test fixture")
      })
    ).rejects.toThrow("rollback test fixture")
    expect(await t.db.select().from(oauthClient)).toEqual(before)
  }, 30_000)

  test("upgrades only the seed-owned diagnostics client and restores exact maintenance grants on reseed", async () => {
    const originalClients = await t.db.select().from(oauthClient)
    const originalResources = await t.db.select().from(oauthResource)
    await expect(
      t.db.transaction(async (tx) => {
        await tx
          .update(oauthClient)
          .set({ clientCredentialsScopes: targets.map(({ scope }) => scope) })
          .where(eq(oauthClient.clientId, fixture.clientId))
        for (const { resource, maintenanceScope } of targets) {
          const [row] = await tx.select().from(oauthResource).where(eq(oauthResource.identifier, resource))
          if (!row) throw Error("Missing fixture API resource")
          await tx
            .update(oauthResource)
            .set({ allowedScopes: row.allowedScopes?.filter((scope) => scope !== maintenanceScope) })
            .where(eq(oauthResource.id, row.id))
        }
        expect(await seedDemo(tx, demo)).toMatchObject({ clients: { created: 0 } })
        const after = await tx.select().from(oauthClient)
        const [seeded] = after.filter(({ clientId }) => clientId === fixture.clientId)
        const [original] = originalClients.filter(({ clientId }) => clientId === fixture.clientId)
        expect(seeded).toEqual({ ...original, clientCredentialsScopes: expectedGrants, updatedAt: seeded?.updatedAt })
        expect(after.filter(({ clientId }) => clientId !== fixture.clientId)).toEqual(
          originalClients.filter(({ clientId }) => clientId !== fixture.clientId)
        )
        const resources = await tx.select().from(oauthResource)
        for (const row of resources) {
          const originalResource = originalResources.find(({ id }) => id === row.id)
          if (!originalResource) throw Error("Unexpected API resource")
          expect(row.allowedScopes).toEqual(originalResource.allowedScopes)
        }
        expect(await seedDemo(tx, demo)).toMatchObject({ clients: { created: 0 } })
        expect(await tx.select().from(oauthClient)).toEqual(after)
        expect(await tx.select().from(oauthResource)).toEqual(resources)
        await tx
          .update(oauthClient)
          .set({ clientCredentialsScopes: [...expectedGrants, "api:unexpected"] })
          .where(eq(oauthClient.clientId, fixture.clientId))
        const tampered = await tx.select().from(oauthClient)
        await expect(seedDemo(tx, demo)).rejects.toThrow("conflicts with an existing client")
        expect(await tx.select().from(oauthClient)).toEqual(tampered)
        expect(await tx.select().from(oauthResource)).toEqual(resources)
        throw Error("rollback fixture")
      })
    ).rejects.toThrow("rollback fixture")
    expect(await t.db.select().from(oauthClient)).toEqual(originalClients)
    expect(await t.db.select().from(oauthResource)).toEqual(originalResources)
  }, 30_000)

  test("reseeding leaves existing combined Bookie login intact while refusing shared credentials", async () => {
    const before = await t.db.select().from(oauthClient)
    await expect(
      seedDemo(t.db, {
        ...demo,
        bookieServiceClient: {
          clientId: "csk-bookie-id",
          clientSecret: bookieService.clientSecret
        }
      })
    ).rejects.toThrow("conflicts with an existing client")
    await expect(
      seedDemo(t.db, {
        ...demo,
        bookieServiceClient: {
          clientId: bookieService.clientId,
          clientSecret: "csk-bookie-secret"
        }
      })
    ).rejects.toThrow("conflicts with an existing client")
    expect(await t.db.select().from(oauthClient)).toEqual(before)
    await expect(
      t.db.transaction(async (tx) => {
        await tx
          .update(oauthClient)
          .set({
            grantTypes: ["authorization_code", "client_credentials"],
            clientCredentialsScopes: ["api:website.revalidate"]
          })
          .where(eq(oauthClient.clientId, "csk-bookie-id"))
        const combined = await tx.select().from(oauthClient)
        expect(await seedDemo(tx, demo)).toMatchObject({ clients: { created: 0 } })
        expect(await tx.select().from(oauthClient)).toEqual(combined)
        throw Error("rollback fixture")
      })
    ).rejects.toThrow("rollback fixture")
    expect(await t.db.select().from(oauthClient)).toEqual(before)
  }, 30_000)

  test("scope owned by another resource is refused atomically", async () => {
    const before = await t.db.select().from(oauthResource)
    await expect(
      t.db.transaction(async (tx) => {
        await tx.insert(oauthResource).values({
          id: "unrelated-resource",
          identifier: "https://unrelated.example.test",
          name: "Other",
          allowedScopes: ["api:klokkylen.maintenance.storage-cleanup.run"]
        })
        const conflicting = await tx.select().from(oauthResource)
        await expect(seedDemo(tx, demo)).rejects.toThrow("DEV Ops scope conflicts")
        expect(await tx.select().from(oauthResource)).toEqual(conflicting)
        throw new Error("rollback test fixture")
      })
    ).rejects.toThrow("rollback test fixture")
    expect(await t.db.select().from(oauthResource)).toEqual(before)
  }, 30_000)
})

describe("optional DEV Ops seed setting", () => {
  test("absent is optional and invalid credentials never appear in the error", () => {
    expect(parseOpsServiceClient(undefined)).toBeUndefined()
    expect(parseOpsServiceClient("")).toBeUndefined()
    expect(parseOpsServiceClient(JSON.stringify(fixture))).toEqual(fixture)
    for (const value of [
      "not-json-bad-secret",
      '{"clientId":" ","clientSecret":"bad-secret"}',
      '{"clientId":"id","clientSecret":"bad-secret","extra":true}',
      '{"clientSecret":"bad-secret"}'
    ]) {
      expect(() => parseOpsServiceClient(value)).toThrow("Invalid DEMO_OPS_SERVICE_CLIENT")
      expect(() => parseOpsServiceClient(value)).not.toThrow("bad-secret")
    }
  })
})

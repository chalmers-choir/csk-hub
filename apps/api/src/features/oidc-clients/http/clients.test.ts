import { afterAll, expect, test } from "bun:test"
import { verifyBearerToken } from "better-auth/oauth2"
import { eq, sql } from "drizzle-orm"
import type { Transaction } from "@/core/db"
import {
  oauthAccessToken,
  oauthClient,
  oauthClientResource,
  oauthConsent,
  oauthRefreshToken,
  oauthResource
} from "@/core/db/schema/auth"
import { createApiHarness, testOrigin } from "@test/api"
import { captureLogs } from "@test/logs"
import { createTestDatabase, describeWithDatabase } from "@test/database"

const database = await createTestDatabase()

describeWithDatabase("OIDC client administration over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)
  const path = "/api/v1/oidc-clients"
  const details = {
    name: "Choir Website",
    signIn: true,
    redirectUrls: ["https://choir.example.test/callback"],
    scopes: ["email"],
    claimGroups: ["website-access"],
    clientCredentialsScopes: []
  }

  test("creates and edits a client and lists the saved settings without exposing credentials", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })

    const creation = await h.request(path, { cookie, body: { action: "create", ...details } })
    expect(creation.status).toBe(200)
    const { credentials } = await creation.json()
    expect(credentials).toEqual({ clientId: expect.any(String), secret: expect.any(String) })

    const edit = await h.request(path, {
      cookie,
      body: {
        action: "edit",
        clientId: credentials.clientId,
        ...details,
        name: "New Website",
        claimGroups: ["bookie-access"]
      }
    })
    expect(edit.status).toBe(200)
    expect(await edit.json()).toEqual({ credentials: null })

    const listed = await h.request(path, { cookie })
    expect(listed.status).toBe(200)
    const collection = await listed.json()
    expect(collection.discoveryUrl).toBe("http://localhost:3101/api/auth/.well-known/openid-configuration")
    expect(collection.items).toEqual([
      {
        ...details,
        id: credentials.clientId,
        name: "New Website",
        disabled: false,
        claimGroups: ["bookie-access"]
      }
    ])
  })

  test("enforces distinct client types at registration and token issuance", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const creation = await h.request(path, { cookie, body: { action: "create", ...details } })
    const { clientId } = (await creation.json()).credentials
    const registration = {
      action: "registerResource",
      identifier: "https://website.example.test",
      name: "Website",
      scopes: ["api:website.revalidate"]
    }
    expect((await h.request(path, { cookie, body: registration })).status).toBe(200)
    expect(
      (await h.request(path, { cookie, body: { ...registration, identifier: "https://other.example.test" } })).status
    ).toBe(400)
    const change = { ...registration, action: "editResource", name: "Website API" }
    expect((await h.request(path, { cookie, body: { ...change, scopes: ["api:new"] } })).status).toBe(400)
    expect((await h.request(path, { cookie, body: { ...change, scopes: [...change.scopes, "api:new"] } })).status).toBe(
      200
    )
    const grant = "api:website.revalidate"
    // Obtain the original clear credential from the create response, not stored hash.
    const rotation = await h.request(path, { cookie, body: { action: "rotate", clientId } })
    expect(rotation.status).toBe(200)
    const loginSecret = (await rotation.json()).credentials.secret
    const machineDetails = {
      ...details,
      signIn: false,
      redirectUrls: [],
      scopes: [],
      claimGroups: [],
      clientCredentialsScopes: [grant]
    }
    const save = (body: Record<string, unknown>) => h.request(path, { cookie, body })
    const machine = async (client: { clientId: string; secret: string }, resource?: string, post = false) =>
      h.request("/api/auth/oauth2/token", {
        body: new URLSearchParams({
          grant_type: "client_credentials",
          scope: grant,
          ...(resource ? { resource } : {}),
          ...(post ? { client_id: client.clientId, client_secret: client.secret } : {})
        }),
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          ...(!post
            ? { authorization: `Basic ${Buffer.from(`${client.clientId}:${client.secret}`).toString("base64")}` }
            : {})
        },
        origin: null
      })
    const combined = { ...details, clientCredentialsScopes: [grant] }
    expect((await save({ action: "create", ...combined })).status).toBe(400)
    for (const endpoint of ["/api/auth/admin/oauth2/create-client", "/api/auth/admin/oauth2/update-client"]) {
      expect(
        (
          await h.request(endpoint, {
            cookie,
            body: {
              client_id: clientId,
              grant_types: ["authorization_code", "client_credentials"],
              client_credentials_scopes: [grant],
              redirect_uris: details.redirectUrls
            }
          })
        ).status
      ).toBe(404)
    }
    expect((await save({ action: "edit", clientId, ...combined })).status).toBe(400)
    expect((await save({ action: "edit", clientId, ...machineDetails })).status).toBe(400)
    expect((await save({ action: "create", ...machineDetails, redirectUrls: details.redirectUrls })).status).toBe(400)
    expect((await machine({ clientId, secret: loginSecret })).status).not.toBe(200)
    // Even an inconsistent scope stored on a login-only row does not enable client credentials.
    await t.db
      .update(oauthClient)
      .set({ clientCredentialsScopes: [grant] })
      .where(eq(oauthClient.clientId, clientId))
    expect((await machine({ clientId, secret: loginSecret })).status).not.toBe(200)
    await t.db
      .update(oauthClient)
      .set({ grantTypes: ["authorization_code", "client_credentials"] })
      .where(eq(oauthClient.clientId, clientId))
    for (const resource of [undefined, registration.identifier]) {
      const denied = await machine({ clientId, secret: loginSecret }, resource)
      expect(denied.status).toBe(400)
      expect(await denied.json()).toMatchObject({ error: "unauthorized_client" })
    }
    await t.db
      .update(oauthClient)
      .set({ tokenEndpointAuthMethod: "client_secret_post" })
      .where(eq(oauthClient.clientId, clientId))
    const deniedPost = await machine({ clientId, secret: loginSecret }, registration.identifier, true)
    expect(deniedPost.status).toBe(400)
    expect(await deniedPost.json()).toMatchObject({ error: "unauthorized_client" })
    await t.db
      .update(oauthClient)
      .set({ tokenEndpointAuthMethod: "client_secret_basic" })
      .where(eq(oauthClient.clientId, clientId))
    const created = await save({ action: "create", ...machineDetails })
    expect(created.status).toBe(200)
    const { credentials: service } = await created.json()
    const issued = await machine(service, registration.identifier)
    expect(issued.status).toBe(200)
    const { access_token: serviceToken } = await issued.json()
    expect((await machine(service)).status).toBe(200)
    await t.db
      .update(oauthClient)
      .set({ tokenEndpointAuthMethod: "client_secret_post" })
      .where(eq(oauthClient.clientId, service.clientId))
    expect((await machine(service, registration.identifier, true)).status).toBe(200)
    await t.db
      .update(oauthClient)
      .set({ tokenEndpointAuthMethod: "client_secret_basic" })
      .where(eq(oauthClient.clientId, service.clientId))
    const [serviceRow] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, service.clientId))
    expect(serviceRow).toMatchObject({
      grantTypes: ["client_credentials"],
      redirectUris: [],
      metadata: { csk: { releasedClaims: [] } }
    })
    expect(serviceRow?.scopes?.filter(Boolean)).toEqual([])
    expect((await save({ action: "edit", clientId: service.clientId, ...details })).status).toBe(400)
    // Service credential cannot exchange a real authorization code or a delegated token.
    expect(
      (
        await h.request("/api/auth/oauth2/token", {
          body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:token-exchange",
            resource: registration.identifier,
            scope: "user:member.read",
            subject_token: serviceToken,
            subject_token_type: "urn:ietf:params:oauth:token-type:access_token"
          }),
          headers: {
            "content-type": "application/x-www-form-urlencoded",
            authorization: `Basic ${Buffer.from(`${service.clientId}:${service.secret}`).toString("base64")}`
          },
          origin: null
        })
      ).status
    ).not.toBe(200)
    const rotated = await save({ action: "rotate", clientId: service.clientId })
    const { credentials: replacement } = await rotated.json()
    expect((await machine(service)).status).not.toBe(200)
    expect((await machine(replacement)).status).toBe(200)
    const codeVerifier = "v".repeat(64)
    const [callback] = details.redirectUrls
    if (!callback) throw Error("Missing fixture callback")
    const authorize = await h.request(
      `/api/auth/oauth2/authorize?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: callback,
        response_type: "code",
        scope: "openid email",
        state: "state",
        code_challenge: new Bun.CryptoHasher("sha256").update(codeVerifier).digest("base64url"),
        code_challenge_method: "S256"
      })}`,
      { cookie, headers: { accept: "text/html" } }
    )
    const code = new URL(authorize.headers.get("location") ?? "", testOrigin).searchParams.get("code")
    expect(code).toBeTruthy()
    const exchange = (credentials: { clientId: string; secret: string }) =>
      h.request("/api/auth/oauth2/token", {
        body: new URLSearchParams({
          grant_type: "authorization_code",
          redirect_uri: callback,
          code: code ?? "",
          code_verifier: codeVerifier
        }),
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.secret}`).toString("base64")}`
        },
        origin: null
      })
    expect((await exchange(replacement)).status).not.toBe(200)
    expect((await exchange({ clientId, secret: loginSecret })).status).toBe(200)
    expect((await save({ action: "disable", clientId: service.clientId, disabled: true })).status).toBe(200)
    expect((await machine(replacement)).status).not.toBe(200)
  })

  test("distinguishes an existing API origin, duplicate or owned scopes and malformed input", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const id = crypto.randomUUID()
    const identifier = `https://${id}.example.test`
    const other = `https://other-${id}.example.test`
    const scope = `api:workshop.${id}.read`
    const nextScope = `api:workshop.${id}.diagnostics`
    const registration = { action: "registerResource", name: "Workshop API", identifier, scopes: [scope] }
    const save = (body: Record<string, unknown>) => h.request(path, { cookie, body })
    expect((await save(registration)).status).toBe(200)

    for (const [command, issue] of [
      [
        { ...registration, scopes: [nextScope] },
        { path: ["identifier"], code: "resource-already-registered" }
      ],
      [
        { ...registration, action: "editResource", identifier: other },
        { path: ["identifier"], code: "resource-missing" }
      ],
      [
        { ...registration, action: "editResource", scopes: [nextScope] },
        { path: ["scopes"], code: "existing-scope-required" }
      ],
      [
        { ...registration, identifier: other },
        { path: ["scopes", 0], code: "scope-already-registered" }
      ],
      [
        { ...registration, identifier: other, scopes: [nextScope, nextScope] },
        { path: ["scopes", 1], code: "duplicate-scope" }
      ],
      [
        { ...registration, identifier: `${other}/path` },
        { path: ["identifier"], code: "custom" }
      ],
      [
        { ...registration, identifier: other, scopes: ["invalid scope"] },
        { path: ["scopes", 0], code: "invalid_format" }
      ]
    ] as const) {
      const result = await save(command)
      expect(result.status).toBe(400)
      expect(await result.json()).toEqual({ code: "VALIDATION_FAILED", issues: [issue] })
    }

    // None of the refused operations changes the already registered resource.
    const before = await (await h.request(path, { cookie })).json()
    expect(before.resources.find((resource: { identifier: string }) => resource.identifier === identifier)).toEqual({
      id: expect.any(String),
      name: registration.name,
      identifier,
      scopes: [scope],
      disabled: false
    })
    expect((await save({ ...registration, action: "editResource", scopes: [scope, nextScope] })).status).toBe(200)
    const after = await (await h.request(path, { cookie })).json()
    expect(
      after.resources.find((resource: { identifier: string }) => resource.identifier === identifier)
    ).toMatchObject({ scopes: [scope, nextScope] })
  })

  test("a grantless Service Client can be provisioned, granted access and returned to no grants", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const identifier = "https://dormant-service.example.test"
    const scope = "api:dormant-service.read"
    const save = (body: Record<string, unknown>) => h.request(path, { cookie, body })
    expect((await save({ action: "registerResource", name: "Dormant service", identifier, scopes: [scope] })).ok).toBe(
      true
    )
    const details = {
      name: "Ready for later",
      signIn: false,
      redirectUrls: [],
      scopes: [],
      claimGroups: [],
      clientCredentialsScopes: []
    }
    const created = await save({ action: "create", ...details })
    expect(created.status).toBe(200)
    const {
      credentials: { clientId, secret }
    } = await created.json()
    const [registered] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, clientId))
    expect(registered?.clientCredentialsScopes).toEqual([])
    expect(registered?.scopes?.filter(Boolean)).toEqual([])
    expect(registered?.grantTypes).toEqual(["client_credentials"])
    const issue = (requested?: string) =>
      h.request("/api/auth/oauth2/token", {
        body: new URLSearchParams({
          grant_type: "client_credentials",
          resource: identifier,
          ...(requested !== undefined ? { scope: requested } : {})
        }),
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}`
        },
        origin: null
      })
    for (const requested of [undefined, "", scope, "openid", " "]) {
      expect((await issue(requested)).ok).toBe(false)
    }
    // The registration remains the same and needs no credential rotation.
    expect((await save({ action: "edit", ...details, clientId, clientCredentialsScopes: [scope] })).ok).toBe(true)
    expect((await issue(scope)).ok).toBe(true)
    expect((await issue("openid")).ok).toBe(false)
    expect((await save({ action: "edit", ...details, clientId })).ok).toBe(true)
    const [revoked] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, clientId))
    expect(revoked?.clientCredentialsScopes).toEqual([])
    expect((await issue(scope)).ok).toBe(false)
    expect((await issue()).ok).toBe(false)
    await t.db.update(oauthClient).set({ clientCredentialsScopes: null }).where(eq(oauthClient.clientId, clientId))
    expect((await issue(scope)).ok).toBe(false)
    expect((await issue()).ok).toBe(false)
  })

  test("issues only registered grants and stops issuance on resource or client revocation", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const identifier = "https://workshop.example.test"
    const scope = "api:workshop.read"
    const save = (body: Record<string, unknown>) => h.request(path, { cookie, body })
    expect(
      (await save({ action: "registerResource", name: "Workshop", identifier, scopes: [scope, "user:admin.workshop"] }))
        .status
    ).toBe(200)
    const machine = {
      action: "create",
      name: "Reader",
      signIn: false,
      scopes: [],
      claimGroups: [],
      redirectUrls: [],
      clientCredentialsScopes: [scope]
    }
    expect((await save({ ...machine, clientCredentialsScopes: ["api:unknown"] })).status).toBe(400)
    const { credentials } = await (await save(machine)).json()
    const { clientId, secret } = credentials
    const issue = (resource = identifier, requested = scope, password = secret) =>
      h.auth.handler(
        new Request("http://localhost:3101/api/auth/oauth2/token", {
          method: "POST",
          headers: { authorization: `Basic ${Buffer.from(`${clientId}:${password}`).toString("base64")}` },
          body: new URLSearchParams({ grant_type: "client_credentials", resource, scope: requested })
        })
      )
    expect((await issue()).status).toBe(200)
    expect((await issue("https://other.example.test")).ok).toBe(false)
    expect((await issue(identifier, "user:admin.workshop")).ok).toBe(false)
    for (const disabled of [true, false]) {
      expect((await save({ action: "toggleResource", identifier, disabled })).status).toBe(200)
      expect((await issue()).ok).toBe(!disabled)
    }
    const rotated = await (await save({ action: "rotate", clientId })).json()
    expect((await issue()).ok).toBe(false)
    expect((await issue(identifier, scope, rotated.credentials.secret)).ok).toBe(true)
    await save({ action: "disable", clientId, disabled: true })
    expect((await issue(identifier, scope, rotated.credentials.secret)).ok).toBe(false)
    const delegated = await save({ ...details, action: "create", scopes: ["user:admin.workshop"] })
    expect(delegated.status).toBe(200)
  })

  test("corrects an API audience without replacing the resource, scopes or client grants", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const id = crypto.randomUUID()
    const identifier = `https://wrong-${id}.example.test`
    const newIdentifier = `https://correct-${id}.example.test`
    const otherIdentifier = `https://other-${id}.example.test`
    const scope = `api:resource.${id}.read`
    const save = (body: Record<string, unknown>) => h.request(path, { cookie, body })
    expect((await save({ action: "registerResource", name: "Resource", identifier, scopes: [scope] })).ok).toBe(true)
    expect(
      (
        await save({
          action: "registerResource",
          name: "Other",
          identifier: otherIdentifier,
          scopes: [`api:other.${id}.read`]
        })
      ).ok
    ).toBe(true)
    const { credentials } = await (
      await save({
        action: "create",
        name: "Service",
        signIn: false,
        scopes: [],
        claimGroups: [],
        redirectUrls: [],
        clientCredentialsScopes: [scope]
      })
    ).json()
    const { clientId, secret } = credentials
    const issue = (resource: string) =>
      h.auth.handler(
        new Request("http://localhost:3101/api/auth/oauth2/token", {
          method: "POST",
          headers: { authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}` },
          body: new URLSearchParams({ grant_type: "client_credentials", resource, scope })
        })
      )
    const [original] = await t.db.select().from(oauthResource).where(eq(oauthResource.identifier, identifier))
    const link = {
      id: crypto.randomUUID(),
      clientId,
      resourceId: identifier,
      metadata: { legacy: true },
      createdAt: new Date("2026-12-01T10:00:00Z")
    }
    await t.db.insert(oauthClientResource).values(link)
    const command = { action: "changeResourceOrigin", resourceId: original.id, identifier, newIdentifier }
    const oldToken = await issue(identifier)
    expect(oldToken.ok).toBe(true)

    for (const [invalid, code] of [
      [{ ...command, newIdentifier: otherIdentifier }, "resource-origin-in-use"],
      [{ ...command, newIdentifier: `${newIdentifier}/path` }, "custom"],
      [{ ...command, newIdentifier: `${newIdentifier}/` }, "custom"],
      [{ ...command, newIdentifier: newIdentifier.replace("https:", "http:") }, "custom"]
    ] as const) {
      const denied = await save(invalid)
      expect(denied.status).toBe(400)
      expect(await denied.json()).toEqual({ code: "VALIDATION_FAILED", issues: [{ path: ["newIdentifier"], code }] })
      expect((await t.db.select().from(oauthResource).where(eq(oauthResource.id, original.id)))[0]).toEqual(original)
    }
    expect((await issue(identifier)).ok).toBe(true)
    expect((await issue(newIdentifier)).ok).toBe(false)

    // The original Better Auth foreign key refuses a direct identifier update while linked.
    await expect(
      t.db.update(oauthResource).set({ identifier: newIdentifier }).where(eq(oauthResource.id, original.id)).execute()
    ).rejects.toMatchObject({ cause: { code: "23503" } })

    // Force the last write to fail and verify that both the resource and its link are restored.
    await t.db.execute(
      sql`alter table oauth_client_resource add constraint fixture_reinsert_refused check (resource_id not like 'https://correct-%')`
    )
    try {
      using logs = captureLogs()
      expect((await save(command)).status).toBe(500)
      expect(logs.error).toHaveBeenCalledWith("request.failed", { err: expect.anything() })
      expect((await t.db.select().from(oauthResource).where(eq(oauthResource.id, original.id)))[0]).toEqual(original)
      expect((await t.db.select().from(oauthClientResource).where(eq(oauthClientResource.id, link.id)))[0]).toEqual(
        link
      )
    } finally {
      await t.db.execute(sql`alter table oauth_client_resource drop constraint fixture_reinsert_refused`)
    }
    expect((await issue(identifier)).ok).toBe(true)
    expect((await issue(newIdentifier)).ok).toBe(false)
    expect((await save(command)).ok).toBe(true)
    const [changed] = await t.db.select().from(oauthResource).where(eq(oauthResource.id, original.id))
    expect(changed).toEqual({ ...original, identifier: newIdentifier, updatedAt: expect.any(Date) })
    const [changedLink] = await t.db.select().from(oauthClientResource).where(eq(oauthClientResource.id, link.id))
    expect(changedLink).toEqual({ ...link, resourceId: newIdentifier })
    const { items } = await (await h.request(path, { cookie })).json()
    expect(items.find((item: { id: string }) => item.id === clientId)).toMatchObject({
      clientCredentialsScopes: [scope]
    })
    expect((await issue(identifier)).ok).toBe(false)
    const newToken = await issue(newIdentifier)
    expect(newToken.ok).toBe(true)
    const jwks = await (await h.auth.handler(new Request("http://localhost:3101/api/auth/jwks"))).json()
    for (const [token, audience] of [
      [oldToken, identifier],
      [newToken, newIdentifier]
    ] as const) {
      const { access_token } = await token.json()
      expect(
        await verifyBearerToken(access_token, {
          jwksFetch: async () => jwks,
          verifyOptions: { issuer: "http://localhost:3101/api/auth", audience }
        })
      ).toMatchObject({ aud: audience, client_id: clientId, scope })
    }
    expect((await save(command)).status).toBe(400)
  })

  test("an audience correction waits for concurrent grant mutations, without losing or resurrecting links", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const id = crypto.randomUUID()
    const identifier = `https://concurrent-${id}.example.test`
    const newIdentifier = `https://updated-${id}.example.test`
    const finalIdentifier = `https://final-${id}.example.test`
    const otherIdentifier = `https://unrelated-${id}.example.test`
    const scope = `api:concurrent.${id}.read`
    const save = (body: Record<string, unknown>) => h.request(path, { cookie, body })
    for (const origin of [identifier, otherIdentifier]) {
      expect(
        (
          await save({
            action: "registerResource",
            identifier: origin,
            name: "Resource",
            scopes: [origin === identifier ? scope : `api:other.${id}.read`]
          })
        ).status
      ).toBe(200)
    }
    const [resource] = await t.db.select().from(oauthResource).where(eq(oauthResource.identifier, identifier))
    async function service() {
      const created = await save({
        action: "create",
        name: "Service",
        signIn: false,
        scopes: [],
        claimGroups: [],
        redirectUrls: [],
        clientCredentialsScopes: [scope]
      })
      expect(created.status).toBe(200)
      return (await created.json()).credentials.clientId as string
    }
    const [retainedClient, removedClient, addedClient] = [await service(), await service(), await service()]
    const link = (clientId: string, resourceId: string) => ({
      id: crypto.randomUUID(),
      clientId,
      resourceId,
      metadata: { test: clientId },
      createdAt: new Date("2026-12-01T11:00:00Z")
    })
    const retained = link(retainedClient, identifier)
    const removed = link(removedClient, identifier)
    const added = link(addedClient, identifier)
    const unrelated = link(addedClient, otherIdentifier)
    await t.db.insert(oauthClientResource).values([retained, removed, unrelated])

    async function correctWhileWritePending(
      from: string,
      to: string,
      relation: "oauth_client" | "oauth_client_resource",
      mutate: (tx: Transaction) => Promise<unknown>
    ) {
      const ready = Promise.withResolvers<void>()
      const release = Promise.withResolvers<void>()
      const writing = t.db.transaction(async (tx) => {
        await mutate(tx)
        ready.resolve()
        await release.promise
      })
      let correction: ReturnType<typeof save> | undefined
      try {
        await Promise.race([
          ready.promise,
          writing.then(() => {
            throw Error("Expected an open grant transaction")
          })
        ])
        correction = save({
          action: "changeResourceOrigin",
          resourceId: resource.id,
          identifier: from,
          newIdentifier: to
        })
        // Observe the actual lock wait rather than assuming a delay is long enough.
        const deadline = Date.now() + 4_000
        let waiting = false
        do {
          const { rows } = await t.db.execute<{ waiting: boolean }>(sql`select exists (
            select 1 from pg_locks where database = (select oid from pg_database where datname = current_database())
              and relation = ${relation}::regclass and mode = 'ShareRowExclusiveLock' and not granted
          ) as waiting`)
          waiting = rows[0].waiting
          if (!waiting) await Bun.sleep(10)
        } while (!waiting && Date.now() < deadline)
        expect(waiting).toBe(true)
      } finally {
        release.resolve()
        await writing
        if (correction) expect((await correction).status).toBe(200)
      }
    }

    await correctWhileWritePending(identifier, newIdentifier, "oauth_client_resource", async (tx) => {
      await tx.delete(oauthClientResource).where(eq(oauthClientResource.id, removed.id))
      await tx.insert(oauthClientResource).values(added)
    })
    expect(await t.db.select().from(oauthClientResource).where(eq(oauthClientResource.resourceId, identifier))).toEqual(
      []
    )
    const changed = await t.db
      .select()
      .from(oauthClientResource)
      .where(eq(oauthClientResource.resourceId, newIdentifier))
    expect(changed).toHaveLength(2)
    expect(changed).toEqual(
      expect.arrayContaining([
        { ...retained, resourceId: newIdentifier },
        { ...added, resourceId: newIdentifier }
      ])
    )

    await correctWhileWritePending(newIdentifier, finalIdentifier, "oauth_client", async (tx) => {
      await tx.delete(oauthClient).where(eq(oauthClient.clientId, retainedClient))
    })
    expect(
      await t.db.select().from(oauthClientResource).where(eq(oauthClientResource.resourceId, newIdentifier))
    ).toEqual([])
    expect(
      await t.db.select().from(oauthClientResource).where(eq(oauthClientResource.resourceId, finalIdentifier))
    ).toEqual([{ ...added, resourceId: finalIdentifier }])
    expect(await t.db.select().from(oauthClientResource).where(eq(oauthClientResource.id, unrelated.id))).toEqual([
      unrelated
    ])
    expect((await t.db.select().from(oauthResource).where(eq(oauthResource.id, resource.id)))[0]).toMatchObject({
      identifier: finalIdentifier,
      allowedScopes: [scope]
    })
  }, 20_000)

  test("requires an Admin for every management operation", async () => {
    const { cookie } = await h.signedIn()
    const clientId = "some-client"
    for (const [credentials, status] of [
      [cookie, 403],
      [undefined, 401]
    ] as const) {
      expect((await h.request(path, { cookie: credentials })).status).toBe(status)
      for (const body of [
        { action: "registerResource", identifier: "https://other.example.test", name: "Other", scopes: ["api:other"] },
        {
          action: "changeResourceOrigin",
          resourceId: "some-resource",
          identifier: "https://other.example.test",
          newIdentifier: "https://new.example.test"
        },
        { action: "toggleResource", identifier: "https://other.example.test", disabled: true },
        { action: "create", ...details },
        { action: "edit", clientId, ...details },
        { action: "disable", clientId, disabled: true },
        { action: "rotate", clientId },
        { action: "delete", clientId },
        {}
      ]) {
        expect((await h.request(path, { cookie: credentials, body })).status).toBe(status)
      }
    }
  })

  test("rejects malformed redirect URLs, absent sign-in redirects and unsupported scopes before saving", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    for (const [changes, field] of [
      [{ redirectUrls: ["not a URL"] }, "redirectUrls"],
      [{ redirectUrls: [] }, "redirectUrls"],
      [{ scopes: ["api:other:read"] }, "scopes"],
      [{ claimGroups: ["unknown"] }, "claimGroups"]
    ] as const) {
      const invalid = await h.request(path, {
        cookie,
        body: { action: "create", ...details, name: "Invalid client", ...changes }
      })
      expect(invalid.status).toBe(400)
      expect(await invalid.json()).toMatchObject({
        code: "VALIDATION_FAILED",
        issues: [{ path: expect.arrayContaining([field]) }]
      })
    }
    const listed = await h.request(path, { cookie })
    expect((await listed.json()).items.some(({ name }: { name: string }) => name === "Invalid client")).toBe(false)
  })

  test("deletes only deactivated clients and cascades only their dependent records", async () => {
    const { cookie, member } = await h.signedIn({ role: "admin" })
    const save = (body: Record<string, unknown>) => h.request(path, { cookie, body })
    const suffix = crypto.randomUUID()
    const identifier = `https://retirement-${suffix}.example.test`
    const scope = `api:retirement.${suffix}.read`
    expect(
      (await save({ action: "registerResource", identifier, name: "Retirement test", scopes: [scope] })).status
    ).toBe(200)
    async function service(name: string) {
      const created = await save({
        action: "create",
        name,
        signIn: false,
        redirectUrls: [],
        scopes: [],
        claimGroups: [],
        clientCredentialsScopes: [scope]
      })
      expect(created.status).toBe(200)
      return (await created.json()).credentials as { clientId: string; secret: string }
    }
    const retired = await service("Retired reader")
    const retained = await service("Retained reader")
    for (const { clientId } of [retired, retained]) {
      const refreshId = crypto.randomUUID()
      const base = { clientId, userId: member.id, scopes: [scope] }
      await t.db.insert(oauthClientResource).values({ id: crypto.randomUUID(), clientId, resourceId: identifier })
      await t.db.insert(oauthConsent).values({ id: crypto.randomUUID(), ...base })
      await t.db.insert(oauthRefreshToken).values({ id: refreshId, token: crypto.randomUUID(), ...base })
      await t.db
        .insert(oauthAccessToken)
        .values({ id: crypto.randomUUID(), token: crypto.randomUUID(), refreshId, ...base })
    }
    const issue = ({ clientId, secret }: typeof retired) =>
      h.request("/api/auth/oauth2/token", {
        body: new URLSearchParams({ grant_type: "client_credentials", resource: identifier, scope }),
        headers: {
          authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded"
        },
        origin: null
      })
    expect((await issue(retired)).ok).toBe(true)
    expect((await issue(retained)).ok).toBe(true)
    const command = { action: "delete", clientId: retired.clientId }
    const disable = (disabled: boolean) => save({ action: "disable", clientId: retired.clientId, disabled })
    const refused = async () => {
      const response = await save(command)
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({
        code: "VALIDATION_FAILED",
        issues: [{ path: [], code: "client-must-be-disabled" }]
      })
    }
    await refused()
    expect((await disable(true)).ok).toBe(true)
    expect((await issue(retired)).ok).toBe(false)
    // An old confirmation must not delete a client that has since been reactivated.
    expect((await disable(false)).ok).toBe(true)
    await refused()
    expect((await issue(retired)).ok).toBe(true)
    expect((await disable(true)).ok).toBe(true)
    const { cookie: ordinary } = await h.signedIn()
    expect((await h.request(path, { cookie: ordinary, body: command })).status).toBe(403)
    expect(
      (await h.request("/api/auth/oauth2/delete-client", { cookie, body: { client_id: retired.clientId } })).status
    ).toBe(404)
    expect((await save(command)).status).toBe(200)
    expect((await save(command)).status).toBe(404)
    expect((await issue(retired)).ok).toBe(false)
    expect((await issue(retained)).ok).toBe(true)
    const listed = await (await h.request(path, { cookie })).json()
    expect(listed.items.find(({ id }: { id: string }) => id === retired.clientId)).toBeUndefined()
    expect(listed.items.find(({ id }: { id: string }) => id === retained.clientId)).toMatchObject({ disabled: false })
    for (const table of [oauthClient, oauthClientResource, oauthConsent, oauthRefreshToken, oauthAccessToken]) {
      expect(await t.db.select({ id: table.id }).from(table).where(eq(table.clientId, retired.clientId))).toEqual([])
      expect(
        (await t.db.select({ id: table.id }).from(table).where(eq(table.clientId, retained.clientId))).length
      ).toBeGreaterThan(0)
    }
    expect((await t.db.select().from(oauthResource).where(eq(oauthResource.identifier, identifier))).length).toBe(1)
  })

  test("rotates a secret only in the command response and disables and re-enables a client", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const creation = await h.request(path, { cookie, body: { action: "create", ...details } })
    const { credentials: created } = await creation.json()
    const clientId = created.clientId
    const rotate = await h.request(path, { cookie, body: { action: "rotate", clientId } })
    expect(rotate.status).toBe(200)
    const { credentials } = await rotate.json()
    expect(credentials).toEqual({ clientId, secret: expect.any(String) })
    expect(credentials.secret).not.toBe(created.secret)
    for (const disabled of [true, false]) {
      const change = await h.request(path, { cookie, body: { action: "disable", clientId, disabled } })
      expect(change.status).toBe(200)
      expect(await change.json()).toEqual({ credentials: null })
      const response = await h.request(path, { cookie })
      expect((await response.json()).items.find(({ id }: { id: string }) => id === clientId)).toEqual({
        ...details,
        id: clientId,
        disabled
      })
    }
  })
})

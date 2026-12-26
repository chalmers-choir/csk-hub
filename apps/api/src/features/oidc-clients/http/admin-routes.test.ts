import { afterAll, expect, test } from "bun:test"
import { createApiHarness } from "@test/api"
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
      { ...details, id: credentials.clientId, name: "New Website", disabled: false, claimGroups: ["bookie-access"] }
    ])
  })

  test("grants and withdraws an API scope on a sign-in client without changing its sign-in settings", async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const creation = await h.request(path, { cookie, body: { action: "create", ...details } })
    const { clientId } = (await creation.json()).credentials
    for (const clientCredentialsScopes of [["api:website.revalidate"], []]) {
      const body = { action: "edit", clientId, ...details, clientCredentialsScopes }
      expect((await h.request(path, { cookie, body })).status).toBe(200)
      const { items } = await (await h.request(path, { cookie })).json()
      expect(items.find(({ id }: { id: string }) => id === clientId)).toEqual({
        ...details,
        id: clientId,
        disabled: false,
        clientCredentialsScopes
      })
    }
  })

  test("requires an Admin for every management operation", async () => {
    const { cookie } = await h.signedIn()
    const clientId = "some-client"
    for (const [credentials, status] of [
      [cookie, 403],
      [undefined, 401]
    ] as const) {
      expect((await h.request(path, { cookie: credentials })).status).toBe(status)
      for (const body of [
        { action: "create", ...details },
        { action: "edit", clientId, ...details },
        { action: "disable", clientId, disabled: true },
        { action: "rotate", clientId },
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

  test("registers and clears an approved exact logout URI and rejects bypasses", async () => {
    const previous = process.env.OIDC_BACKCHANNEL_LOGOUT_ORIGINS
    process.env.OIDC_BACKCHANNEL_LOGOUT_ORIGINS = "https://choir.example.test"
    try {
      const { cookie } = await h.signedIn({ role: "admin" })
      const backchannelLogoutUri = "https://choir.example.test/logout"
      const command = { action: "create", ...details, backchannelLogoutUri }
      const invalid = await h.request(path, {
        cookie,
        body: { ...command, backchannelLogoutUri: "https://other.example.test/logout" }
      })
      expect(invalid.status).toBe(400)
      const created = await h.request(path, { cookie, body: command })
      expect(created.status).toBe(200)
      const { clientId } = (await created.json()).credentials
      const getClient = async () =>
        (await (await h.request(path, { cookie })).json()).items.find(({ id }: { id: string }) => id === clientId)
      expect((await getClient()).backchannelLogoutUri).toBe(backchannelLogoutUri)
      const bypass = await h.request("/api/auth/admin/oauth2/update-client", {
        cookie,
        body: {
          client_id: clientId,
          backchannel_logout_uri: "https://other.example.test/logout"
        }
      })
      expect(bypass.status).toBe(404)
      expect(
        (await h.request(path, { cookie, body: { action: "edit", clientId, ...details, backchannelLogoutUri: null } }))
          .status
      ).toBe(200)
      expect((await getClient()).backchannelLogoutUri).toBeUndefined()
    } finally {
      if (previous === undefined) delete process.env.OIDC_BACKCHANNEL_LOGOUT_ORIGINS
      else process.env.OIDC_BACKCHANNEL_LOGOUT_ORIGINS = previous
    }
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

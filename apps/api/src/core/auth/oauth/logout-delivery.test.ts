import { afterAll, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import { oauthAccessToken, oauthClient, session, user } from "@/core/db/schema/auth"
import { oauthLogoutDelivery } from "@/core/db/schema/oauth-logout"
import { createTestDatabase, describeWithDatabase } from "../../../../test/database"
import { createTestMailer } from "../../../../test/mailer"
import { createAuth } from "../create-auth"
import { deliverLogout, logoutClaims, recordLoginClaims } from "./logout-delivery"
import { readLogoutOrigins } from "./logout-config"

const database = await createTestDatabase()
describeWithDatabase("durable OIDC logout", database, (t) => {
  afterAll(() => t.drop())
  const origin = "https://bookie.example.org"
  const issuer = "https://hub.example.org/api/auth"
  const origins = readLogoutOrigins(origin)

  async function login() {
    const userId = crypto.randomUUID()
    const sessionId = crypto.randomUUID()
    const clientId = crypto.randomUUID()
    const tokenId = crypto.randomUUID()
    const now = new Date()
    await t.db.insert(user).values({ id: userId, name: "Singer", email: `${userId}@example.org`, role: "user" })
    await t.db
      .insert(session)
      .values({ id: sessionId, userId, token: sessionId, updatedAt: now, expiresAt: new Date(now.getTime() + 3600000) })
    await t.db.insert(oauthClient).values({
      id: clientId,
      clientId,
      redirectUris: [`${origin}/callback`],
      backchannelLogoutUri: `${origin}/logout`,
      grantTypes: ["authorization_code"],
      subjectType: "public"
    })
    await t.db
      .insert(oauthAccessToken)
      .values({ id: tokenId, clientId, userId, sessionId, createdAt: now, scopes: ["openid"] })
    return { userId, sessionId, clientId, tokenId }
  }
  const rows = (clientId: string) =>
    t.db.select().from(oauthLogoutDelivery).where(eq(oauthLogoutDelivery.clientId, clientId))

  test("session deletion queues the exact sid atomically and revokes its access token", async () => {
    const a = await login()
    const b = await login()
    await expect(
      t.db.transaction(async (tx) => {
        await tx.delete(session).where(eq(session.id, a.sessionId))
        throw new Error("rollback")
      })
    ).rejects.toThrow("rollback")
    expect(await rows(a.clientId)).toHaveLength(0)
    await t.db.delete(session).where(eq(session.id, a.sessionId))
    expect(await rows(a.clientId)).toMatchObject([{ userId: a.userId, sessionId: a.sessionId }])
    expect(await rows(b.clientId)).toHaveLength(0)
    expect(
      (await t.db.select().from(oauthAccessToken).where(eq(oauthAccessToken.id, a.tokenId)))[0]?.revoked
    ).toBeInstanceOf(Date)
    await t.db.delete(oauthLogoutDelivery).where(eq(oauthLogoutDelivery.clientId, a.clientId))
  })

  test("role and changed claims queue subject logout without deleting the Hub session", async () => {
    const a = await login()
    await recordLoginClaims(t.db, a.clientId, a.userId, { roles: ["user"] })
    expect(await rows(a.clientId)).toHaveLength(0)
    await t.db.update(user).set({ role: "admin" }).where(eq(user.id, a.userId))
    expect(await rows(a.clientId)).toMatchObject([{ userId: a.userId, sessionId: null }])
    expect(await t.db.select().from(session).where(eq(session.id, a.sessionId))).toHaveLength(1)
    await recordLoginClaims(t.db, a.clientId, a.userId, { roles: ["admin"] })
    await recordLoginClaims(t.db, a.clientId, a.userId, { roles: ["admin"] })
    expect(await rows(a.clientId)).toHaveLength(2)
    await t.db.delete(oauthLogoutDelivery).where(eq(oauthLogoutDelivery.clientId, a.clientId))
  })

  test("logout token is signed by Hub's published JWK with the receiving client's audience", async () => {
    const { mailer } = createTestMailer()
    const auth = createAuth({
      baseURL: issuer.replace("/api/auth", ""),
      secret: "logout-signing-integration-test-secret-123",
      database: t.db,
      production: false,
      allowLocalCallbacks: false,
      mailer
    })
    const claims = logoutClaims(
      { id: crypto.randomUUID(), userId: "user-1", clientId: "client-1", sessionId: "session-1", eventAt: new Date() },
      issuer
    )
    const { token } = await auth.api.signJWT({ body: { payload: claims } })
    const [header, payload, signature] = token.split(".") as [string, string, string]
    const protectedHeader = JSON.parse(Buffer.from(header, "base64url").toString())
    const jwks = await auth.api.getJwks()
    const key = jwks.keys.find((entry) => entry.kid === protectedHeader.kid)
    if (!key) throw new Error("Expected signing key in JWKS")
    expect(protectedHeader.alg).toBe("EdDSA")
    const publicKey = await crypto.subtle.importKey("jwk", key, { name: "Ed25519" }, false, ["verify"])
    expect(
      await crypto.subtle.verify(
        "Ed25519",
        publicKey,
        Buffer.from(signature, "base64url"),
        new TextEncoder().encode(`${header}.${payload}`)
      )
    ).toBe(true)
    expect(JSON.parse(Buffer.from(payload, "base64url").toString())).toEqual(claims)
  })

  test("failed delivery retries the same event identity, then removes successful work", async () => {
    const a = await login()
    await t.db.delete(session).where(eq(session.id, a.sessionId))
    const claims: ReturnType<typeof logoutClaims>[] = []
    let attempt = 0
    let now = new Date(Date.now() + 1000)
    const options = {
      issuer,
      origins,
      now: () => now,
      sign: async (payload: ReturnType<typeof logoutClaims>) => {
        claims.push(payload)
        return "signed"
      },
      fetcher: (async (input: RequestInfo | URL, init?: RequestInit) => {
        expect(String(input)).toBe(`${origin}/logout`)
        expect(init?.redirect).toBe("manual")
        expect(String(init?.body)).toBe("logout_token=signed")
        return new Response(null, { status: ++attempt === 1 ? 503 : 204 })
      }) as typeof fetch
    }
    expect(await deliverLogout(t.db, options)).toBe(true)
    expect((await rows(a.clientId))[0]?.attempts).toBe(1)
    expect(await deliverLogout(t.db, options)).toBe(false)
    now = new Date(now.getTime() + 6000)
    expect(await deliverLogout(t.db, options)).toBe(true)
    expect(claims[0]).toEqual(claims[1])
    expect(await rows(a.clientId)).toHaveLength(0)
  })
})

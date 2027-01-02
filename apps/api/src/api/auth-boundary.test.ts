import { afterAll, expect, test } from "bun:test"
import { getCurrentActor } from "@csk-hub/api-client"
import { clearedCookies, cookieHeader, createApiHarness, sessionCookieNames, testOrigin } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { captureLogs } from "@test/logs"
import { eq } from "drizzle-orm"
import sharp from "sharp"
import { withReleasedClaims } from "@/core/auth/oauth/client-claims"
import { session, user, verification } from "@/core/db/schema/auth"

const database = await createTestDatabase()
afterAll(() => database?.drop())

const day = 24 * 60 * 60 * 1000

describeWithDatabase("API auth boundary over HTTP", database, (t) => {
  const hub = createApiHarness(t)

  test("signs in with the existing session cookies and resolves the actor", async () => {
    const member = await hub.createMember()

    const { response, cookie } = await hub.signIn(member)

    const sessionCookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith("better-auth.session_token="))
    expect(sessionCookie).toContain("HttpOnly")
    expect(sessionCookie).toContain("SameSite=Lax")
    expect(sessionCookie).toContain("Path=/")
    expect(sessionCookie).toContain(`Max-Age=${(30 * day) / 1000}`)
    const me = await getCurrentActor({ client: hub.client(cookie) })
    expect(me.response?.status).toBe(200)
    expect(me.data).toEqual({ userId: member.id, isAdmin: false, impersonatedBy: null })
    const betterAuthSession = await hub.request("/api/auth/get-session", { cookie })
    expect(await betterAuthSession.json()).toMatchObject({ user: { id: member.id } })
  })

  test("logs who signed in and refused sign-ins, without the email address", async () => {
    const member = await hub.createMember()
    using logs = captureLogs()

    await hub.signIn(member)
    const refused = await hub.request("/api/auth/sign-in/email", {
      body: { email: member.email, password: "wrong-password" }
    })

    expect(refused.status).toBe(401)
    expect(logs.audit.mock.calls).toEqual([
      ["auth.signed_in", { method: "/sign-in/email", actorId: member.id }],
      ["auth.sign_in_denied", { method: "/sign-in/email", reason: "INVALID_EMAIL_OR_PASSWORD" }]
    ])
  })

  test("expires an unremembered session after a day without renewing it", async () => {
    const member = await hub.createMember()
    const signInStartedAt = Date.now()
    const response = await hub.request("/api/auth/sign-in/email", {
      body: { email: member.email, password: "api-test-password", rememberMe: false }
    })

    expect(response.status).toBe(200)
    const sessionCookie = response.headers
      .getSetCookie()
      .find((value) => value.startsWith("better-auth.session_token="))
    expect(sessionCookie).toBeDefined()
    expect(sessionCookie).not.toMatch(/;\s*(Max-Age|Expires)=/i)
    const [stored] = await t.db.select().from(session).where(eq(session.userId, member.id))
    expect(stored?.expiresAt.getTime()).toBeGreaterThanOrEqual(signInStartedAt + day)
    expect(stored?.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + day)

    const reload = await hub.request("/api/auth/get-session?disableCookieCache=true", {
      cookie: cookieHeader(response)
    })

    expect(reload.status).toBe(200)
    const [reloaded] = await t.db.select().from(session).where(eq(session.userId, member.id))
    expect(reloaded?.expiresAt).toEqual(stored?.expiresAt)
  })

  test("keeps sign-up Invite-only", async () => {
    const email = `${crypto.randomUUID()}@example.test`

    const response = await hub.request("/api/auth/sign-up/email", {
      body: { email, password: "uninvited-password", name: "Uninvited" }
    })

    expect(response.ok).toBe(false)
    expect(await t.db.select().from(user).where(eq(user.email, email))).toEqual([])
  })

  test("verifies a signed-in User's email with the native verification link", async () => {
    const { member, cookie } = await hub.signedIn()
    const sent = await hub.request("/api/auth/send-verification-email", {
      body: { email: member.email, callbackURL: "/me/settings" },
      cookie
    })
    expect(sent.status).toBe(200)
    const link = hub.mail.findLast(({ kind, to }) => kind === "sendVerificationEmail" && to === member.email)?.url
    expect(link).toBeString()
    const verified = await hub.request(new URL(link ?? "").pathname + new URL(link ?? "").search, { cookie })
    expect(verified.status).toBe(302)
    expect(new URL(verified.headers.get("location") ?? "", testOrigin).pathname).toBe("/me/settings")
    const [updated] = await t.db.select().from(user).where(eq(user.id, member.id))
    expect(updated?.emailVerified).toBe(true)
  })

  test("offers no sign-in by emailed code or magic link, even if an old token remains", async () => {
    const member = await hub.createMember()
    const token = crypto.randomUUID()
    await t.db.insert(verification).values({
      id: crypto.randomUUID(),
      identifier: `magic-link:${token}`,
      value: JSON.stringify({ type: "magic-link", email: member.email, name: member.name }),
      expiresAt: new Date(Date.now() + 60_000)
    })
    for (const path of [
      "/sign-in/email-otp",
      "/sign-in/magic-link",
      "/email-otp/send-verification-otp",
      "/email-otp/reset-password"
    ]) {
      const response = await hub.request(`/api/auth${path}`, { body: { email: member.email, otp: "123456" } })
      expect(response.status).toBe(404)
    }
    const used = await hub.request(`/api/auth/magic-link/verify?token=${token}`)
    expect(used.status).toBe(404)
    expect(cookieHeader(used)).toBe("")
    expect(hub.mail.filter(({ to }) => to === member.email)).toEqual([])
  })

  test("sets an invited User's first password and verifies the mailed address without signing them in", async () => {
    const secure = createApiHarness(t, { requireEmailVerification: true })
    const email = `${crypto.randomUUID()}@example.test`
    const { user: invited } = await secure.auth.api.createUser({ body: { name: "Invited", email } })
    await secure.auth.api.requestPasswordReset({ body: { email, redirectTo: "/reset-password" } })
    const link = new URL(
      secure.mail.findLast(({ kind, to }) => kind === "sendResetPassword" && to === email)?.url ?? ""
    )
    const opened = await secure.request(link.pathname + link.search)
    expect(opened.status).toBe(302)
    expect(cookieHeader(opened)).toBe("")
    const token = new URL(opened.headers.get("location") ?? "", testOrigin).searchParams.get("token")
    expect(token).toBeTruthy()
    const body = { token, newPassword: "a-new-password" }
    expect((await secure.request("/api/auth/reset-password", { body })).status).toBe(200)
    expect((await secure.request("/api/auth/reset-password", { body })).status).toBe(400)
    expect(await t.db.$count(session, eq(session.userId, invited.id))).toBe(0)

    const signIn = () => secure.request("/api/auth/sign-in/email", { body: { email, password: body.newPassword } })
    const [current] = await t.db.select().from(user).where(eq(user.id, invited.id))
    expect(current?.emailVerified).toBe(true)
    expect((await signIn()).status).toBe(200)
    expect(secure.mail.filter(({ kind }) => kind === "sendVerificationEmail")).toEqual([])
  })

  test("does not turn a verification link into sign-in for a member with two-factor enabled", async () => {
    const { member } = await hub.signedInWithTotp()
    await t.db.delete(session).where(eq(session.userId, member.id))
    await t.db.update(user).set({ emailVerified: false }).where(eq(user.id, member.id))
    await hub.auth.api.sendVerificationEmail({ body: { email: member.email } })
    const link = new URL(
      hub.mail.findLast(({ kind, to }) => kind === "sendVerificationEmail" && to === member.email)?.url ?? ""
    )
    const verified = await hub.request(link.pathname + link.search)
    expect(verified.status).toBe(302)
    expect(cookieHeader(verified)).toBe("")
    expect(await t.db.$count(session, eq(session.userId, member.id))).toBe(0)
  })

  test("allows self-service username updates but not registered name or image changes", async () => {
    const { member, cookie } = await hub.signedIn()
    for (const body of [{ name: "Different" }, { image: "https://example.test/photo" }, { image: null }]) {
      expect((await hub.request("/api/auth/update-user", { body, cookie })).status).toBe(403)
    }
    const username = `singer_${crypto.randomUUID().slice(0, 8)}`
    expect((await hub.request("/api/auth/update-user", { body: { username }, cookie })).status).toBe(200)
    const [updated] = await t.db.select().from(user).where(eq(user.id, member.id))
    expect(updated).toMatchObject({ name: member.name, image: null, username })
  })

  test("asks for the second factor after a password reset, sends no code by email and accepts a recovery code", async () => {
    const { member, backupCodes } = await hub.signedInWithTotp()
    await hub.request("/api/auth/request-password-reset", { body: { email: member.email } })
    const url = hub.mail.findLast(({ kind, to }) => kind === "sendResetPassword" && to === member.email)?.url ?? ""
    const token = new URL(url).pathname.split("/").at(-1)
    const reset = await hub.request("/api/auth/reset-password", { body: { token, newPassword: "a-new-password" } })
    expect(reset.status).toBe(200)

    const password = await hub.request("/api/auth/sign-in/email", {
      body: { email: member.email, password: "a-new-password" }
    })
    expect(await password.json()).toMatchObject({ twoFactorRedirect: true, twoFactorMethods: ["totp"] })
    const cookie = cookieHeader(password)
    expect((await hub.request("/api/v1/me", { cookie })).status).toBe(401)
    const emailed = await hub.request("/api/auth/two-factor/send-otp", { body: {}, cookie })
    expect(emailed.status).toBe(400)

    const recovered = await hub.request("/api/auth/two-factor/verify-backup-code", {
      body: { code: backupCodes[0] },
      cookie
    })
    expect(recovered.status).toBe(200)
    expect((await hub.request("/api/v1/me", { cookie: cookieHeader(recovered) })).status).toBe(200)
  })

  test("rejects auth requests from untrusted origins", async () => {
    const member = await hub.createMember()
    using logs = captureLogs()

    const response = await hub.request("/api/auth/sign-in/email", {
      body: { email: member.email, password: "api-test-password" },
      origin: "https://attacker.example",
      cookie: "csk-origin-test=1"
    })

    expect(response.status).toBe(403)
    expect(response.headers.getSetCookie()).toEqual([])
    expect(logs.error).toHaveBeenCalledWith("auth.library", { detail: "Invalid origin: https://attacker.example" })
  })

  test("applies sign-out on the next protected operation despite the cookie cache", async () => {
    const { cookie } = await hub.signedIn()
    expect((await hub.request("/api/v1/me", { cookie })).status).toBe(200)

    expect((await hub.request("/api/auth/sign-out", { body: {}, cookie })).status).toBe(200)

    const me = await hub.request("/api/v1/me", { cookie })
    expect(me.status).toBe(401)
    expect(await me.json()).toEqual({ code: "UNAUTHENTICATED" })
  })

  test("refuses an expired session", async () => {
    const { member, cookie } = await hub.signedIn()

    await t.db
      .update(session)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(session.userId, member.id))

    const me = await hub.request("/api/v1/me", { cookie })
    expect(me.status).toBe(401)
    expect(clearedCookies(me)).toEqual(sessionCookieNames())
  })

  test("refuses a revoked session and clears its cookies", async () => {
    const { member, cookie } = await hub.signedIn()

    await t.db.delete(session).where(eq(session.userId, member.id))

    const me = await hub.request("/api/v1/me", { cookie })
    expect(me.status).toBe(401)
    expect(clearedCookies(me)).toEqual(sessionCookieNames())
    expect(me.headers.get("cache-control")).toBe("private, no-store")
  })

  test("clears a stale session's host-only cookies over HTTPS", async () => {
    const secureHub = createApiHarness(t, { origin: "https://hub.example" })
    const { member, cookie } = await secureHub.signedIn()
    expect(cookie).toStartWith("__Host-better-auth.")

    await t.db.delete(session).where(eq(session.userId, member.id))

    // This is the browser startup read after a database reset, with the old signed cookie
    // still present. It is a confirmed signed-out answer rather than an internal failure.
    const startup = await secureHub.request("/api/auth/get-session?disableCookieCache=true", { cookie })
    expect(startup.status).toBe(200)
    expect(await startup.json()).toBeNull()
    // Better Auth may expire session_data twice. Every required cookie is cleared; duplicates
    // are safe as long as both expiry instructions agree.
    expect([...new Set(clearedCookies(startup))]).toEqual(sessionCookieNames("__Host-"))
    const me = await secureHub.request("/api/v1/me", { cookie })
    expect(me.status).toBe(401)
    expect(clearedCookies(me)).toEqual(sessionCookieNames("__Host-"))
    // Browsers reject a __Host- cookie unless it is Secure, Path=/ and has no Domain.
    for (const value of [...startup.headers.getSetCookie(), ...me.headers.getSetCookie()]) {
      expect(value).toContain("Secure")
      expect(value).toContain("Path=/")
      expect(value.toLowerCase()).not.toContain("domain=")
    }
  })

  test("neither extends a session nor sets cookies while reading authority", async () => {
    const { member, cookie } = await hub.signedIn()
    // Old enough for Better Auth's daily refresh, which authority reads must not perform.
    const expiresAt = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    await t.db.update(session).set({ expiresAt }).where(eq(session.userId, member.id))

    const me = await hub.request("/api/v1/me", { cookie })

    expect(me.status).toBe(200)
    expect(me.headers.getSetCookie()).toEqual([])
    const [stored] = await t.db.select().from(session).where(eq(session.userId, member.id))
    expect(stored?.expiresAt.getTime()).toBe(expiresAt.getTime())
  })

  test("extends a session older than a day when the web app reloads it, and sends the renewed cookie", async () => {
    const { member, cookie } = await hub.signedIn()
    // Last renewed just over a day ago.
    const expiresAt = new Date(Date.now() + 29 * day - 60_000)
    await t.db.update(session).set({ expiresAt }).where(eq(session.userId, member.id))

    const reloadStartedAt = Date.now()
    const reload = await hub.request("/api/auth/get-session?disableCookieCache=true", { cookie })

    expect(reload.status).toBe(200)
    expect(await reload.json()).toMatchObject({ user: { id: member.id } })
    const sessionCookie = reload.headers.getSetCookie().find((value) => value.startsWith("better-auth.session_token="))
    expect(sessionCookie).toContain(`Max-Age=${(30 * day) / 1000}`)
    const [stored] = await t.db.select().from(session).where(eq(session.userId, member.id))
    expect(stored?.expiresAt.getTime()).toBeGreaterThanOrEqual(reloadStartedAt + 30 * day)
    expect(stored?.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 30 * day)
  })

  test("refuses an Deactivated User's existing session and new sign-ins", async () => {
    const { member, cookie } = await hub.signedIn()

    await hub.setAccount(member.id, { banned: true })

    expect((await hub.request("/api/v1/me", { cookie })).status).toBe(401)
    const signIn = await hub.request("/api/auth/sign-in/email", {
      body: { email: member.email, password: "api-test-password" }
    })
    expect(signIn.status).toBe(403)
    expect(signIn.headers.getSetCookie()).toEqual([])
  })

  test("applies a changed role on the next protected operation", async () => {
    const { member, cookie } = await hub.signedIn()

    await hub.setAccount(member.id, { role: "admin" })

    expect(await (await hub.request("/api/v1/me", { cookie })).json()).toMatchObject({ isAdmin: true })
  })

  test("reserves Hub-owned account changes for its administration commands", async () => {
    const { member, cookie } = await hub.signedIn({ role: "admin" })
    for (const path of [
      "/create-user",
      "/update-user",
      "/set-role",
      "/ban-user",
      "/unban-user",
      "/remove-user",
      "/set-user-password"
    ]) {
      expect((await hub.request(`/api/auth/admin${path}`, { body: { userId: member.id }, cookie })).status).toBe(404)
    }
    // Server-side administration still uses Better Auth's own methods.
    await hub.auth.api.setRole({
      headers: new Headers({ cookie }),
      body: { userId: member.id, role: ["user", "admin"] }
    })
    const [current] = await t.db.select().from(user).where(eq(user.id, member.id))
    expect(current?.role).toBe("user,admin")
  })

  test("lets Better Auth authorize native Admin reads and session revocation", async () => {
    const { cookie: adminCookie } = await hub.signedIn({ role: "admin" })
    const { member, cookie } = await hub.signedIn()
    for (const path of [`/get-user?id=${member.id}`, "/list-users"]) {
      expect((await hub.request(`/api/auth/admin${path}`, { cookie })).status).toBe(403)
      expect((await hub.request(`/api/auth/admin${path}`, { cookie: adminCookie })).status).toBe(200)
    }
    const body = { userId: member.id }
    for (const path of ["/list-user-sessions", "/revoke-user-sessions"]) {
      expect((await hub.request(`/api/auth/admin${path}`, { body, cookie })).status).toBe(403)
      expect((await hub.request(`/api/auth/admin${path}`, { body, cookie: adminCookie })).status).toBe(200)
    }
    expect(await t.db.$count(session, eq(session.userId, member.id))).toBe(0)
  })

  test("keeps Admin impersonation unavailable", async () => {
    const { cookie } = await hub.signedIn({ role: "admin" })
    const member = await hub.createMember()
    const response = await hub.request("/api/auth/admin/impersonate-user", { body: { userId: member.id }, cookie })
    expect(response.status).toBe(403)
    expect(await t.db.select().from(session).where(eq(session.userId, member.id))).toEqual([])
  })

  test("reports a stored impersonation in the actor facts", async () => {
    const admin = await hub.createMember({ role: "admin" })
    const { member, cookie } = await hub.signedIn()

    await t.db.update(session).set({ impersonatedBy: admin.id }).where(eq(session.userId, member.id))

    expect(await (await hub.request("/api/v1/me", { cookie })).json()).toEqual({
      userId: member.id,
      isAdmin: false,
      impersonatedBy: admin.id
    })
  })
})

describeWithDatabase("Hub as an OIDC provider over HTTP", database, (t) => {
  const hub = createApiHarness(t)
  const issuer = `${testOrigin}/api/auth`
  const redirectUri = "http://localhost:8787/callback"
  const verifier = "v".repeat(64)
  const challenge = Buffer.from(new Bun.CryptoHasher("sha256").update(verifier).digest()).toString("base64url")

  test("serves both discovery documents at their existing paths", async () => {
    const openId = await hub.request("/api/auth/.well-known/openid-configuration", { origin: null })
    const authorizationServer = await hub.request("/.well-known/oauth-authorization-server/api/auth", {
      origin: null
    })

    for (const response of [openId, authorizationServer]) {
      expect(response.status).toBe(200)
      // Public and briefly cacheable, unlike every personalised API response.
      expect(response.headers.get("cache-control")).toStartWith("public, max-age=")
    }
    expect(await openId.json()).toMatchObject({
      issuer,
      authorization_endpoint: `${issuer}/oauth2/authorize`,
      token_endpoint: `${issuer}/oauth2/token`,
      userinfo_endpoint: `${issuer}/oauth2/userinfo`,
      grant_types_supported: [
        "authorization_code",
        "client_credentials",
        "urn:ietf:params:oauth:grant-type:token-exchange"
      ]
    })
    expect(await authorizationServer.json()).toMatchObject({ issuer, token_endpoint: `${issuer}/oauth2/token` })
  })

  test("runs an authorization-code flow for a registered client: authorize, consent, token, userinfo", async () => {
    const owner = await hub.signedIn({ role: "admin" })
    const client = await hub.auth.api.adminCreateOAuthClient({
      headers: new Headers({ cookie: owner.cookie, origin: testOrigin }),
      body: {
        client_name: "Test app",
        redirect_uris: [redirectUri],
        application_type: "web",
        token_endpoint_auth_method: "client_secret_basic",
        grant_types: ["authorization_code"],
        response_types: ["code"],
        scope: "openid profile email",
        require_pkce: true,
        metadata: withReleasedClaims({}, [])
      }
    })
    const { member, cookie } = await hub.signedIn()
    const image = (
      await sharp({ create: { width: 30, height: 30, channels: 3, background: "red" } })
        .png()
        .toBuffer()
    ).toString("base64")
    expect((await hub.request("/api/v1/me/avatar", { cookie, body: { image } })).status).toBe(204)
    const [profile] = await t.db.select().from(user).where(eq(user.id, member.id))
    expect(profile.image).toStartWith(`${testOrigin}/api/v1/members/${member.id}/avatar/`)

    const authorize = await hub.request(
      `/api/auth/oauth2/authorize?${new URLSearchParams({
        client_id: client.client_id,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid profile email",
        state: "test-state",
        code_challenge: challenge,
        code_challenge_method: "S256"
      })}`,
      { cookie, headers: { accept: "text/html" } }
    )
    const consentPage = new URL(authorize.headers.get("location") ?? "", testOrigin)
    expect(consentPage.pathname).toBe("/oauth/consent")

    const consent = await hub.request("/api/auth/oauth2/consent", {
      body: { accept: true, oauth_query: consentPage.search.slice(1) },
      cookie
    })
    const callback = new URL((await consent.json()).url)
    expect(`${callback.origin}${callback.pathname}`).toBe(redirectUri)
    expect(callback.searchParams.get("state")).toBe("test-state")

    const token = await hub.request("/api/auth/oauth2/token", {
      body: new URLSearchParams({
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        code: callback.searchParams.get("code") ?? "",
        code_verifier: verifier
      }),
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: `Basic ${Buffer.from(`${client.client_id}:${client.client_secret}`).toString("base64")}`
      },
      origin: null
    })
    expect(token.status).toBe(200)
    const tokens = await token.json()
    expect(tokens.id_token).toBeString()

    const idClaims = JSON.parse(Buffer.from(tokens.id_token.split(".")[1], "base64url").toString())
    expect(idClaims).toMatchObject({ sub: member.id })
    expect(idClaims).not.toHaveProperty("picture")
    const userInfo = await hub.request("/api/auth/oauth2/userinfo", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
      origin: null
    })
    expect(userInfo.status).toBe(200)
    const claims = await userInfo.json()
    expect(claims).toMatchObject({ sub: member.id, email: member.email, name: member.name })
    expect(claims.picture).toBe(profile.image)
    expect(cookieHeader(userInfo)).toBe("")

    const picturePath = new URL(profile.image ?? "").pathname
    expect((await hub.request(picturePath)).status).toBe(401)
    expect((await hub.request(picturePath, { cookie })).status).toBe(200)

    expect((await hub.request("/api/v1/me/avatar", { cookie, method: "DELETE" })).status).toBe(204)
    expect((await hub.request(picturePath, { cookie })).status).toBe(404)
    const removedPicture = await hub.request("/api/auth/oauth2/userinfo", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
      origin: null
    })
    expect(await removedPicture.json()).not.toHaveProperty("picture")

    // An old auth-field image is not shared with a Login Client either.
    await t.db.update(user).set({ image: "/api/v1/members/private/avatar/version" }).where(eq(user.id, member.id))
    const legacy = await hub.request("/api/auth/oauth2/userinfo", {
      headers: { authorization: `Bearer ${tokens.access_token}` },
      origin: null
    })
    expect(await legacy.json()).toMatchObject({ sub: member.id, email: member.email, picture: null })
  })
})

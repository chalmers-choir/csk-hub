import { afterAll, expect, spyOn, test } from "bun:test"
import { createECDH } from "node:crypto"
import {
  activateAccount,
  getCurrentCapabilities,
  getPushPublicKey,
  getPushSubscriptionStatus,
  registerPushSubscription,
  removePushSubscription,
  sendTestPushNotification,
  updateLocalePreference
} from "@csk-hub/api-client"
import { cookieHeader, createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { captureLogs } from "@test/logs"
import { sql } from "drizzle-orm"
import * as webpush from "web-push"
import { getEnv } from "@/core/config/env"
import { pushSubscription } from "@/core/db/schema/notifications"

const database = await createTestDatabase()
afterAll(() => database?.drop())

const none = {
  admin: false,
  administerUsers: false,
  manageOrganisation: false,
  administerEvents: false,
  broadcastNotifications: false
}

describeWithDatabase("Current User capabilities over HTTP", database, (t) => {
  const hub = createApiHarness(t)

  test("describes an ordinary member without administrative capabilities", async () => {
    const { member, cookie } = await hub.signedIn({ name: "Ordinary Olle" })

    const { data, response } = await getCurrentCapabilities({ client: hub.client(cookie) })

    expect(response?.status).toBe(200)
    expect(response?.headers.get("cache-control")).toBe("private, no-store")
    expect(data).toEqual({
      user: { id: member.id, name: "Ordinary Olle", image: null },
      locale: null,
      permissions: none
    })
  })

  test("grants an Admin every administrative capability", async () => {
    const { cookie } = await hub.signedIn({ role: "admin" })

    const { data } = await getCurrentCapabilities({ client: hub.client(cookie) })

    expect(data?.permissions).toEqual({
      admin: true,
      administerUsers: true,
      manageOrganisation: true,
      administerEvents: true,
      broadcastNotifications: true
    })
  })

  test("reflects a role change on the very next request", async () => {
    const { member, cookie } = await hub.signedIn({ role: "admin" })
    await hub.setAccount(member.id, { role: "user" })

    expect((await getCurrentCapabilities({ client: hub.client(cookie) })).data?.permissions).toEqual(none)
  })

  test("refuses a deactivated member", async () => {
    const { member, cookie } = await hub.signedIn()
    await hub.setAccount(member.id, { banned: true })

    const { response, error } = await getCurrentCapabilities({ client: hub.client(cookie) })

    expect(response?.status).toBe(401)
    expect(error).toEqual({ code: "UNAUTHENTICATED" })
  })
})

describeWithDatabase("Locale preference over HTTP", database, (t) => {
  const hub = createApiHarness(t)

  test("saves the locale, which the capabilities then carry for the web app to start in", async () => {
    const { cookie } = await hub.signedIn()
    const client = hub.client(cookie)

    const { response } = await updateLocalePreference({ client, body: { locale: "de" } })

    expect(response?.status).toBe(204)
    expect((await getCurrentCapabilities({ client })).data?.locale).toBe("de")
  })

  test("rejects an unsupported locale and a signed-out caller", async () => {
    const { cookie } = await hub.signedIn()

    const unsupported = await hub.request("/api/v1/account/locale", {
      method: "PUT",
      cookie,
      body: { locale: "fr" }
    })
    const signedOut = await updateLocalePreference({ client: hub.client(), body: { locale: "en" } })

    expect(unsupported.status).toBe(400)
    expect(signedOut.response?.status).toBe(401)
  })
})

/** What a browser's `PushSubscription.toJSON()` gives, with keys the validation accepts. */
function browserSubscription() {
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`,
    expirationTime: null,
    keys: {
      p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
      auth: Buffer.alloc(16, 1).toString("base64url")
    }
  }
}

/** The push provider is the one thing faked: no test may reach a real push service. */
/** Another suite may have mocked web-push already; its calls are not this test's. */
function fakePushProvider() {
  const send = spyOn(webpush, "sendNotification")
  send.mockClear()
  return send.mockResolvedValue({ statusCode: 201, body: "", headers: {} })
}

describeWithDatabase("Push subscriptions over HTTP", database, (t) => {
  const hub = createApiHarness(t)

  test("gives a member the key browsers subscribe with, and a signed-out caller nothing", async () => {
    const member = hub.client((await hub.signedIn()).cookie)

    const { data, response } = await getPushPublicKey({ client: member })
    const signedOut = await getPushPublicKey({ client: hub.client() })

    expect(response?.status).toBe(200)
    expect(data).toEqual({ publicKey: getEnv().VAPID_PUBLIC_KEY || null })
    expect(signedOut.response?.status).toBe(401)
  })

  test("binds a subscription to its owner only, as the status then reports", async () => {
    const owner = hub.client((await hub.signedIn()).cookie)
    const other = hub.client((await hub.signedIn()).cookie)
    const subscription = browserSubscription()
    const body = { endpoint: subscription.endpoint }
    expect((await getPushSubscriptionStatus({ client: owner, body })).data).toEqual({ binding: "unbound" })

    const registered = await registerPushSubscription({ client: owner, body: subscription })

    expect(registered.response?.status).toBe(204)
    expect((await getPushSubscriptionStatus({ client: owner, body })).data).toEqual({ binding: "bound" })
    expect((await getPushSubscriptionStatus({ client: other, body })).data).toEqual({ binding: "unbound" })
    expect((await removePushSubscription({ client: owner, body })).data).toEqual({ removed: true })
    expect((await getPushSubscriptionStatus({ client: owner, body })).data).toEqual({ binding: "unbound" })
  })

  test("refuses an invalid subscription and reports its endpoint as unsupported", async () => {
    const client = hub.client((await hub.signedIn()).cookie)
    const endpoint = "https://push.example.test/subscription"

    const status = await getPushSubscriptionStatus({ client, body: { endpoint } })
    const refused = await registerPushSubscription({ client, body: { ...browserSubscription(), endpoint } })
    const badKeys = await registerPushSubscription({
      client,
      body: { ...browserSubscription(), keys: { p256dh: "key", auth: "auth" } }
    })

    expect(status.data).toEqual({ binding: "unsupported" })
    expect(refused.response?.status).toBe(400)
    expect(refused.error).toEqual({ code: "INVALID_SUBSCRIPTION" })
    expect(badKeys.error).toEqual({ code: "INVALID_SUBSCRIPTION" })
    expect(await t.db.$count(pushSubscription, sql`${pushSubscription.endpoint} = ${endpoint}`)).toBe(0)
  })

  test("a test notification reaches only the caller's own subscriptions", async () => {
    const client = hub.client((await hub.signedIn()).cookie)
    const mine = browserSubscription()
    await registerPushSubscription({ client, body: mine })
    await registerPushSubscription({ client: hub.client((await hub.signedIn()).cookie), body: browserSubscription() })
    const send = fakePushProvider()

    try {
      const { data } = await sendTestPushNotification({ client, body: { message: "  Hello  " } })

      expect(data).toEqual({ success: true, accepted: 1, failed: 0, failureCategories: {} })
      expect(send.mock.calls.map(([subscription, payload]) => [subscription.endpoint, payload])).toEqual([
        [mine.endpoint, JSON.stringify({ title: "CSK Hub", body: "Hello" })]
      ])
    } finally {
      send.mockRestore()
    }
  })

  test("a test notification without subscriptions delivers nothing, and an empty one is refused", async () => {
    const client = hub.client((await hub.signedIn()).cookie)

    const sent = await sendTestPushNotification({ client, body: { message: "Hello" } })
    const empty = await sendTestPushNotification({ client, body: { message: "   " } })

    expect(sent.data).toEqual({
      success: false,
      error: "noActiveSubscriptions",
      accepted: 0,
      failed: 0,
      failureCategories: {}
    })
    expect(empty.response?.status).toBe(400)
  })

  test("refuses a signed-out caller", async () => {
    const client = hub.client()
    const subscription = browserSubscription()

    const answers = await Promise.all([
      getPushSubscriptionStatus({ client, body: { endpoint: subscription.endpoint } }),
      registerPushSubscription({ client, body: subscription }),
      sendTestPushNotification({ client, body: { message: "Hello" } }),
      removePushSubscription({ client, body: { endpoint: subscription.endpoint } })
    ])

    expect(answers.map((answer) => answer.response?.status)).toEqual([401, 401, 401, 401])
  })

  test("a failed binding lookup is an error, never an absent binding", async () => {
    const client = hub.client((await hub.signedIn()).cookie)
    const { endpoint } = browserSubscription()
    await t.db.execute(sql`alter table push_subscription rename to push_subscription_unavailable`)
    using logs = captureLogs()

    try {
      const answer = await getPushSubscriptionStatus({ client, body: { endpoint } })

      expect(answer.response?.status).toBe(500)
      expect(answer.data).toBeUndefined()
      expect(logs.error).toHaveBeenCalledWith("request.failed", { err: expect.any(Error) })
    } finally {
      await t.db.execute(sql`alter table push_subscription_unavailable rename to push_subscription`)
    }
  })

  test("stops an Deactivated User testing, reading or adding bindings", async () => {
    const { member, cookie } = await hub.signedIn()
    const client = hub.client(cookie)
    const subscription = browserSubscription()
    await registerPushSubscription({ client, body: subscription })
    await hub.setAccount(member.id, { banned: true })
    const send = fakePushProvider()

    try {
      const tested = await sendTestPushNotification({ client, body: { message: "Hello" } })
      const status = await getPushSubscriptionStatus({ client, body: { endpoint: subscription.endpoint } })
      const registered = await registerPushSubscription({ client, body: browserSubscription() })

      expect([tested, status, registered].map((answer) => answer.response?.status)).toEqual([401, 401, 401])
      expect(tested.error).toEqual({ code: "UNAUTHENTICATED" })
      expect(send).not.toHaveBeenCalled()
      expect(await t.db.$count(pushSubscription, sql`${pushSubscription.userId} = ${member.id}`)).toBe(1)
    } finally {
      send.mockRestore()
    }
  })
})

describeWithDatabase("Removing a push binding on sign-out over HTTP", database, (t) => {
  const hub = createApiHarness(t)
  const endpoint = (name: string) => `https://fcm.googleapis.com/fcm/send/${name}`

  async function bind(userId: string, url: string) {
    await t.db
      .insert(pushSubscription)
      .values({ id: crypto.randomUUID(), userId, endpoint: url, p256dh: "key", auth: "auth" })
  }

  test("removes the caller's own binding, even after they became deactivated", async () => {
    const { member, cookie } = await hub.signedIn()
    await bind(member.id, endpoint("own"))
    await hub.setAccount(member.id, { banned: true })

    const { data } = await removePushSubscription({ client: hub.client(cookie), body: { endpoint: endpoint("own") } })

    expect(data).toEqual({ removed: true })
  })

  test("leaves another User's binding alone", async () => {
    const other = await hub.createMember()
    await bind(other.id, endpoint("other"))
    const { cookie } = await hub.signedIn()

    const { data } = await removePushSubscription({ client: hub.client(cookie), body: { endpoint: endpoint("other") } })

    expect(data).toEqual({ removed: false })
    expect(await t.db.$count(pushSubscription, sql`${pushSubscription.endpoint} = ${endpoint("other")}`)).toBe(1)
  })

  test("rejects an endpoint that is not a push service's", async () => {
    const { cookie } = await hub.signedIn()

    const { response, error } = await removePushSubscription({
      client: hub.client(cookie),
      body: { endpoint: "http://attacker.example/push" }
    })

    expect(response?.status).toBe(400)
    expect(error).toEqual({ code: "INVALID_SUBSCRIPTION" })
  })
})

describeWithDatabase("Account activation over HTTP", database, (t) => {
  const hub = createApiHarness(t)

  /** Invites a User without a password and opens their magic link, as the invitation email does. */
  async function openInvitation() {
    const email = `${crypto.randomUUID()}@example.test`
    await hub.auth.api.createUser({ body: { email, name: "Invited Ines", role: "user" } })
    const token = crypto.randomUUID()
    await t.db.execute(
      sql`insert into verification (id, identifier, value, expires_at)
          values (${crypto.randomUUID()}, ${`magic-link:${token}`},
                  ${JSON.stringify({ type: "magic-link", email, name: "Invited Ines" })}, now() + interval '1 hour')`
    )
    const verified = await hub.request(
      `/api/auth/magic-link/verify?token=${token}&callbackURL=/activate&errorCallbackURL=/activation-failed`
    )
    expect(new URL(verified.headers.get("location") ?? "", "http://x").pathname).toBe("/activate")
    return { email, cookie: cookieHeader(verified) }
  }

  test("sets the first password, which then signs the User in", async () => {
    const { email, cookie } = await openInvitation()

    const { response } = await activateAccount({
      client: hub.client(cookie),
      body: { password: "a-new-password", confirmPassword: "a-new-password" }
    })

    expect(response?.status).toBe(204)
    const signIn = await hub.request("/api/auth/sign-in/email", { body: { email, password: "a-new-password" } })
    expect(signIn.status).toBe(200)
  })

  test("names the password policy a rejected password breaks", async () => {
    const { cookie } = await openInvitation()
    const client = hub.client(cookie)

    const codes = await Promise.all(
      [
        { password: "", confirmPassword: "" },
        { password: "short", confirmPassword: "short" },
        { password: "a-new-password", confirmPassword: "another-password" }
      ].map(async (body) => (await activateAccount({ client, body })).error)
    )

    expect(codes).toEqual([
      { code: "PASSWORD_REQUIRED" },
      { code: "PASSWORD_TOO_SHORT" },
      { code: "PASSWORDS_MISMATCH" }
    ])
  })

  test("answers INVALID_LINK without a magic-link session", async () => {
    const { response, error } = await activateAccount({
      client: hub.client(),
      body: { password: "a-new-password", confirmPassword: "a-new-password" }
    })

    expect(response?.status).toBe(401)
    expect(error).toEqual({ code: "INVALID_LINK" })
  })
})

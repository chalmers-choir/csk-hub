import { createServiceVerifier } from "@chalmers-choir/api"
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, organisationYearPeriod } from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { eq, inArray } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import { activityDelivery } from "@/core/db/schema/activity"
import { directMembership, group } from "@/core/db/schema/org-structure"
import { accessReadScope } from "./access"

const env = getEnv()
const database = await createTestDatabase()

const klokkylenScope = "api:csk-hub.notifications.klokkylen.manage"
const bookieScope = "api:csk-hub.notifications.csk-bookie.manage"
const origin = "https://hub.example.test"

describeWithDatabase("Other CSK applications over HTTP", database, (t) => {
  const h: ReturnType<typeof createApiHarness> = createApiHarness(t, {
    origin,
    override: (host) => ({
      ...host,
      verifyService: (scope, authorization) =>
        createServiceVerifier(
          { issuer: `${origin}/api/auth`, resource: origin, scope },
          { fetch: async (url, init) => h.api.request(url, init) }
        )(authorization)
    })
  })
  const tokens = { klokkylen: "", bookie: "", access: "" }
  const redisUrl = env.REDIS_URL

  beforeAll(async () => {
    const { cookie } = await h.signedIn({ role: "admin" })
    const scopes = [klokkylenScope, bookieScope, accessReadScope]
    const save = async (body: Record<string, unknown>) => {
      const response = await h.request("/api/v1/oidc-clients", { cookie, body })
      expect(response.status).toBe(200)
      return response.json()
    }
    await save({ action: "registerResource", identifier: origin, name: "Hub API", scopes })
    const { credentials } = await save({
      action: "create",
      name: "Applications",
      signIn: false,
      scopes: [],
      claimGroups: [],
      redirectUrls: [],
      clientCredentialsScopes: scopes
    })
    const bearer = async (scope: string) => {
      const basic = Buffer.from(`${credentials.clientId}:${credentials.secret}`).toString("base64")
      const response = await h.request("/api/auth/oauth2/token", {
        body: new URLSearchParams({ grant_type: "client_credentials", scope, resource: origin }),
        origin: null,
        headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${basic}` }
      })
      return `Bearer ${(await response.json()).access_token}`
    }
    tokens.klokkylen = await bearer(klokkylenScope)
    tokens.bookie = await bearer(bookieScope)
    tokens.access = await bearer(accessReadScope)
  })
  beforeEach(() => {
    // Queues outbox rows; the harness only records the wake-up.
    env.REDIS_URL = "redis://localhost:6379"
    h.delivery.scheduled = 0
  })
  afterEach(() => {
    env.REDIS_URL = redisUrl
  })
  afterAll(() => t.drop())

  /** A call from another server: a token, and neither cookies nor an Origin. */
  const call = (path: string, token: string, init: { method?: string; body?: unknown } = {}) =>
    h.request(`/api/v1${path}`, { ...init, origin: null, headers: token ? { authorization: token } : {} })

  const emptyReport = (userIds: string[], values: Record<string, unknown> = {}) => ({
    userIds,
    category: "empty-report",
    title: "Klokkylen",
    body: "Päroncidern är slut",
    path: "/admin?tab=reports",
    idempotencyKey: crypto.randomUUID(),
    ...values
  })
  const send = (body: unknown, token = tokens.klokkylen) =>
    call("/applications/klokkylen/notifications", token, { body })
  const choices = (userId: string) => `/applications/klokkylen/notification-preferences/${userId}`
  const choose = (userId: string, categories: Record<string, boolean>, token = tokens.klokkylen) =>
    call(choices(userId), token, { method: "PUT", body: { categories } })
  const deliveriesTo = (...userIds: string[]) =>
    t.db.select().from(activityDelivery).where(inArray(activityDelivery.userId, userIds))

  test("queues a notification that opens the application in Hub's own environment", async () => {
    const member = await h.createMember()
    const deactivated = await h.createMember()
    await h.setAccount(deactivated.id, { banned: true })
    const response = await send(emptyReport([member.id, member.id, deactivated.id, "unknown"]))

    expect(response.status).toBe(202)
    expect(await response.json()).toEqual({ queued: 1 })
    expect(h.delivery.scheduled).toBe(1)
    const queued = await deliveriesTo(member.id, deactivated.id)
    expect(queued).toMatchObject([
      {
        userId: member.id,
        title: "Klokkylen",
        body: "Päroncidern är slut",
        href: "https://dev-klokkylen.chalmerssangkor.se/admin?tab=reports"
      }
    ])
    expect(queued[0]?.pushAfter).not.toBeNull()
  })

  test("a repeated request reaches only Users who have not been notified", async () => {
    const first = await h.createMember()
    const second = await h.createMember()
    const report = emptyReport([first.id])
    expect(await (await send(report)).json()).toEqual({ queued: 1 })
    expect(await (await send(report)).json()).toEqual({ queued: 0 })
    expect(await (await send({ ...report, userIds: [first.id, second.id] })).json()).toEqual({ queued: 1 })
    expect(await deliveriesTo(first.id, second.id)).toHaveLength(2)
  })

  test("applies each User's own choice, and the application's default where there is none", async () => {
    const wants = await h.createMember()
    const declined = await h.createMember()
    const undecided = await h.createMember()
    const everyone = [wants.id, declined.id, undecided.id]
    expect((await choose(wants.id, { "empty-report": true })).status).toBe(204)
    expect((await choose(declined.id, { "empty-report": false })).status).toBe(204)

    const reached = async (values: Record<string, unknown>) => {
      await t.db.delete(activityDelivery).where(inArray(activityDelivery.userId, everyone))
      expect((await send(emptyReport(everyone, values))).status).toBe(202)
      return (await deliveriesTo(...everyone)).map(({ userId }) => userId).sort()
    }
    expect(await reached({})).toEqual([wants.id, undecided.id].sort())
    expect(await reached({ enabledByDefault: false })).toEqual([wants.id])
    // A category nobody chose, named like something every object has.
    expect(await reached({ category: "constructor", enabledByDefault: false })).toEqual([])
  })

  test("keeps the choices an application saves, replacing them as a whole", async () => {
    const member = await h.createMember()
    const read = async () => (await call(choices(member.id), tokens.klokkylen)).json()
    expect(await read()).toEqual({ categories: {} })
    await choose(member.id, { "empty-report": true, wish: false })
    expect(await read()).toEqual({ categories: { "empty-report": true, wish: false } })
    await choose(member.id, { wish: true })
    expect(await read()).toEqual({ categories: { wish: true } })

    await h.setAccount(member.id, { banned: true })
    for (const userId of [member.id, "unknown"]) {
      expect((await call(choices(userId), tokens.klokkylen)).status).toBe(404)
      expect((await choose(userId, {})).status).toBe(404)
    }
  })

  test("an application reaches only its own notifications and choices", async () => {
    const { member, cookie } = await h.signedIn()
    for (const [token, status] of [
      [tokens.bookie, 403],
      [tokens.access, 403],
      ["", 401],
      ["Bearer forged", 401]
    ] as const) {
      expect((await call(choices(member.id), token)).status).toBe(status)
    }
    for (const [token, status] of [
      [tokens.bookie, 403],
      [tokens.access, 403],
      ["Bearer forged", 401]
    ] as const) {
      expect((await send(emptyReport([member.id]), token)).status).toBe(status)
      expect((await choose(member.id, { wish: true }, token)).status).toBe(status)
    }
    expect((await call("/applications/csk-hub/notifications", tokens.klokkylen, { body: {} })).status).toBe(404)
    // A signed-in member is not an application.
    const asMember = await h.request("/api/v1/applications/klokkylen/notifications", {
      cookie,
      body: emptyReport([member.id])
    })
    expect(asMember.status).toBe(401)
    expect(await deliveriesTo(member.id)).toEqual([])
  })

  test("a token does not lift the Origin rule from a request with cookies", async () => {
    const { member, cookie } = await h.signedIn()
    const response = await h.request("/api/v1/applications/klokkylen/notifications", {
      cookie,
      origin: "https://evil.example",
      headers: { authorization: tokens.klokkylen },
      body: emptyReport([member.id])
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toEqual({ code: "FORBIDDEN" })
  })

  test("refuses a path that leaves the application", async () => {
    const member = await h.createMember()
    for (const path of ["//evil.example", "https://evil.example", "admin", ".evil.example", "@evil.example"]) {
      expect((await send(emptyReport([member.id], { path }))).status).toBe(400)
    }
  })

  test("says so when nothing can be delivered", async () => {
    env.REDIS_URL = undefined
    const member = await h.createMember()
    const response = await send(emptyReport([member.id]))
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ code: "DELIVERY_UNAVAILABLE" })
  })

  test("lists everyone with a role in an application, as sign-in releases it", async () => {
    const admin = await h.createMember({ role: "admin" })
    const helper = await h.createMember()
    const former = await h.createMember()
    const deactivated = await h.createMember({ role: "admin" })
    await h.setAccount(deactivated.id, { banned: true })
    const year = currentOrganisationYear(stockholmToday())
    const committees = await t.db
      .insert(group)
      .values([year, year - 1].map((organisationYear) => ({ type: GroupType.SocialCommittee, organisationYear })))
      .returning()
    await t.db.insert(directMembership).values([
      { userId: helper.id, groupId: committees[0].id, ...organisationYearPeriod(year) },
      { userId: former.id, groupId: committees[1].id, ...organisationYearPeriod(year - 1) }
    ])
    const holders = async (app: string) => {
      const response = await call(`/access?app=${app}`, tokens.access)
      expect(response.status).toBe(200)
      const { items } = (await response.json()) as { items: { userId: string; roles: string[] }[] }
      const known = [admin.id, helper.id, former.id, deactivated.id]
      return items
        .filter(({ userId }) => known.includes(userId))
        .sort((a, b) => known.indexOf(a.userId) - known.indexOf(b.userId))
    }
    expect(await holders("klokkylen")).toEqual([
      { userId: admin.id, roles: ["klokkyl_admin"] },
      { userId: helper.id, roles: ["klokkyl_admin"] }
    ])
    expect(await holders("utantill")).toEqual([{ userId: admin.id, roles: ["utantill-admin"] }])
    expect((await call("/access?app=klokkylen", tokens.klokkylen)).status).toBe(403)
    for (const path of ["/access?app=csk-ops", "/access"]) expect((await call(path, tokens.access)).status).toBe(400)
    await t.db.delete(directMembership).where(eq(directMembership.userId, helper.id))
    expect(await holders("klokkylen")).toHaveLength(1)
  })
})

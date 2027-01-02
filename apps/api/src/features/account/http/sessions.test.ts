import { afterAll, expect, test } from "bun:test"
import { getAccountSessions, revokeAccountSession } from "@csk-hub/api-client"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { eq } from "drizzle-orm"
import { session } from "@/core/db/schema/auth"

const database = await createTestDatabase()
afterAll(() => database?.drop())
const day = 24 * 60 * 60 * 1000

describeWithDatabase("Own active sessions over HTTP", database, (t) => {
  const hub = createApiHarness(t, { origin: "https://hub.example" })

  test("lists metadata and revokes by ID for a valid older session, without exposing tokens", async () => {
    const { member, cookie } = await hub.signedIn()
    const second = await hub.signIn(member)
    const other = await hub.signedIn()
    const { session: current } = await (await hub.request("/api/auth/get-session", { cookie })).json()
    const { session: target } = await (await hub.request("/api/auth/get-session", { cookie: second.cookie })).json()
    const { session: foreign } = await (await hub.request("/api/auth/get-session", { cookie: other.cookie })).json()
    const expired = crypto.randomUUID()
    const impersonated = crypto.randomUUID()
    await t.db.insert(session).values([
      { id: expired, token: crypto.randomUUID(), userId: member.id, expiresAt: new Date(Date.now() - 1_000) },
      {
        id: impersonated,
        token: crypto.randomUUID(),
        userId: member.id,
        expiresAt: new Date(Date.now() + day),
        impersonatedBy: other.member.id
      }
    ])
    await t.db
      .update(session)
      .set({ createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) })
      .where(eq(session.id, current.id))
    // Simulate the expired cookie-cache window without changing the valid session token.
    const oldCookie = cookie.split("; ").find((value) => value.startsWith("__Host-better-auth.session_token=")) ?? ""
    expect(oldCookie).not.toBe("")
    const client = hub.client(oldCookie)
    const native = await hub.request("/api/auth/list-sessions", { cookie: oldCookie })
    expect(native.status).toBe(403)
    expect(await native.json()).toMatchObject({ code: "SESSION_NOT_FRESH" })

    const listed = await getAccountSessions({ client })
    expect(listed.response?.status).toBe(200)
    expect(listed.response?.headers.get("cache-control")).toBe("private, no-store")
    expect(listed.data?.map((item) => item.id).sort()).toEqual([current.id, target.id].sort())
    for (const item of listed.data ?? []) {
      expect(Object.keys(item).sort()).toEqual(["expiresAt", "id", "ipAddress", "userAgent"])
    }
    expect(JSON.stringify(listed.data)).not.toContain(current.token)
    expect(JSON.stringify(listed.data)).not.toContain(target.token)
    expect(JSON.stringify(listed.data)).not.toContain(foreign.token)

    for (const id of [foreign.id, expired, impersonated, crypto.randomUUID()]) {
      const refused = await revokeAccountSession({ client, path: { sessionId: id } })
      expect(refused.response?.status).toBe(404)
      expect(refused.error).toEqual({ code: "NOT_FOUND" })
    }
    expect((await revokeAccountSession({ client, path: { sessionId: current.id } })).response?.status).toBe(403)
    expect(
      (
        await hub.request(`/api/v1/account/sessions/${target.id}`, {
          method: "DELETE",
          origin: "https://outside.example",
          cookie: oldCookie
        })
      ).status
    ).toBe(403)
    expect((await getAccountSessions({ client: hub.client(second.cookie) })).response?.status).toBe(200)
    expect((await revokeAccountSession({ client, path: { sessionId: target.id } })).response?.status).toBe(204)
    expect((await getAccountSessions({ client: hub.client(second.cookie) })).response?.status).toBe(401)
    expect((await getAccountSessions({ client })).data?.map((item) => item.id)).toEqual([current.id])
    expect((await getAccountSessions({ client: hub.client(other.cookie) })).data?.map((item) => item.id)).toEqual([
      foreign.id
    ])
  })

  test("refuses signed-out, deactivated and impersonated callers, including Admins", async () => {
    const { member, cookie } = await hub.signedIn({ role: "admin" })
    const other = await hub.signedIn()
    const { session: target } = await (await hub.request("/api/auth/get-session", { cookie: other.cookie })).json()
    const requested = { path: { sessionId: target.id } }
    expect((await getAccountSessions({ client: hub.client() })).response?.status).toBe(401)
    expect((await revokeAccountSession({ ...requested, client: hub.client() })).response?.status).toBe(401)
    const client = hub.client(cookie)
    const foreign = await revokeAccountSession({ ...requested, client })
    expect(foreign.response?.status).toBe(404)
    await t.db.update(session).set({ impersonatedBy: other.member.id }).where(eq(session.userId, member.id))
    expect((await getAccountSessions({ client })).response?.status).toBe(403)
    expect((await revokeAccountSession({ ...requested, client })).response?.status).toBe(403)
    await t.db.update(session).set({ impersonatedBy: null }).where(eq(session.userId, member.id))
    await hub.setAccount(member.id, { banned: true })
    expect((await getAccountSessions({ client })).response?.status).toBe(401)
    expect((await revokeAccountSession({ ...requested, client })).response?.status).toBe(401)
  })
})

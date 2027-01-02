import { afterAll, expect, test } from "bun:test"
import { changeUserRoles, deactivateUser, listChanges, reactivateUser, resetTwoFactor } from "@csk-hub/api-client"
import { eq, sql } from "drizzle-orm"
import { oauthClient, oauthResource, session, user } from "@/core/db/schema/auth"
import { changeLog } from "@/core/db/schema/change-log"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"

const database = await createTestDatabase()

describeWithDatabase("Access changes in the Admin log", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)
  const path = "/api/v1/oidc-clients"
  const details = {
    name: "Audited login",
    signIn: true,
    redirectUrls: ["https://audit.example.test/callback?token=private-fixture"],
    scopes: ["email"],
    claimGroups: ["website-access"],
    clientCredentialsScopes: []
  }

  async function admin(name = "Audit Admin") {
    const { cookie, member } = await h.signedIn({ role: "admin", name })
    return {
      member,
      client: h.client(cookie),
      send: (body: object) => h.request(path, { cookie, body })
    }
  }

  const logged = (actorId: string) =>
    t.db.select().from(changeLog).where(eq(changeLog.actorId, actorId)).orderBy(changeLog.id)

  test("records resource and client access changes without credentials or unneeded personal data", async () => {
    const { member, client, send } = await admin()
    const resource = {
      identifier: "https://audit-api.example.test",
      name: "Audit API",
      scopes: ["api:audit.read"]
    }
    expect((await send({ action: "registerResource", ...resource })).status).toBe(200)
    const [api] = await t.db.select().from(oauthResource).where(eq(oauthResource.identifier, resource.identifier))
    if (!api) throw Error("Fixture resource missing")
    expect((await send({ action: "editResource", ...resource })).status).toBe(200)
    expect(
      (await send({ action: "editResource", ...resource, scopes: [...resource.scopes, "api:audit.write"] })).status
    ).toBe(200)
    const newIdentifier = "https://audit-api-new.example.test"
    expect(
      (
        await send({
          action: "changeResourceOrigin",
          resourceId: api.id,
          identifier: resource.identifier,
          newIdentifier
        })
      ).status
    ).toBe(200)
    expect((await send({ action: "toggleResource", identifier: newIdentifier, disabled: true })).status).toBe(200)
    expect((await send({ action: "toggleResource", identifier: newIdentifier, disabled: true })).status).toBe(200)
    expect((await send({ action: "toggleResource", identifier: newIdentifier, disabled: false })).status).toBe(200)
    const creation = await send({ action: "create", ...details })
    expect(creation.status).toBe(200)
    const { credentials } = await creation.json()
    const [native] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, credentials.clientId))
    if (!native) throw Error("Fixture client missing")
    const clientId = credentials.clientId
    expect((await send({ action: "edit", clientId, ...details })).status).toBe(200)
    expect(
      (
        await send({
          action: "edit",
          clientId,
          ...details,
          redirectUrls: ["https://audit.example.test/new"],
          claimGroups: ["bookie-access"]
        })
      ).status
    ).toBe(200)
    const rotation = await send({ action: "rotate", clientId })
    expect(rotation.status).toBe(200)
    const { credentials: rotated } = await rotation.json()
    expect((await send({ action: "delete", clientId })).status).toBe(400)
    expect((await send({ action: "disable", clientId, disabled: true })).status).toBe(200)
    expect((await send({ action: "disable", clientId, disabled: true })).status).toBe(200)
    expect((await send({ action: "disable", clientId, disabled: false })).status).toBe(200)
    expect((await send({ action: "disable", clientId, disabled: true })).status).toBe(200)
    expect((await send({ action: "delete", clientId })).status).toBe(200)
    const serviceDetails = {
      name: "Audited service",
      signIn: false,
      redirectUrls: [],
      scopes: [],
      claimGroups: [],
      clientCredentialsScopes: ["api:audit.read"]
    }
    const service = await send({ action: "create", ...serviceDetails })
    expect(service.status).toBe(200)
    const { credentials: serviceCredentials } = await service.json()
    expect(
      (
        await send({
          action: "edit",
          clientId: serviceCredentials.clientId,
          ...serviceDetails,
          clientCredentialsScopes: ["api:audit.write"]
        })
      ).status
    ).toBe(200)
    const rows = await logged(member.id)
    expect(rows.map(({ command }) => command)).toEqual([
      "registerResource",
      "editResource",
      "changeResourceOrigin",
      "disableResource",
      "enableResource",
      "createClient",
      "editClient",
      "rotateClient",
      "disableClient",
      "enableClient",
      "disableClient",
      "deleteClient",
      "createClient",
      "editClient"
    ])
    expect(rows.slice(0, 5).every((row) => row.recordId === api.id && row.recordKind === "api-resource")).toBe(true)
    expect(rows.slice(5, 12).every((row) => row.recordId === native.id && row.recordKind === "oidc-client")).toBe(true)
    expect(rows[5]?.after).toMatchObject({
      redirectUrls: ["https://audit.example.test/callback"],
      claimGroups: ["website-access"],
      scopes: ["email"]
    })
    expect(rows[6]?.after).toMatchObject({
      redirectUrls: ["https://audit.example.test/new"],
      claimGroups: ["bookie-access"]
    })
    expect(rows[7]?.after).toEqual(rows[7]?.before)
    expect(rows[11]?.after).toBeNull()
    expect(rows[13]?.after).toMatchObject({ clientCredentialsScopes: ["api:audit.write"] })
    const encoded = JSON.stringify(rows)
    for (const value of [
      credentials.secret,
      rotated.secret,
      native.clientSecret,
      serviceCredentials.secret,
      "private-fixture",
      member.email
    ]) {
      if (typeof value !== "string" || !value) throw Error("Fixture secret or value missing")
      expect(encoded).not.toContain(value)
    }
    expect(rows.every((row) => row.subjectUserId === null)).toBe(true)
    const page = await listChanges({ client, query: { limit: 100 } })
    expect(page.data?.items).toContainEqual(
      expect.objectContaining({
        command: "rotateClient",
        kind: "oidc-client",
        actor: { id: member.id, name: member.name }
      })
    )
    const normal = await h.signedIn()
    expect((await listChanges({ client: h.client(normal.cookie) })).response?.status).toBe(403)
  })

  test("logs account access changes and no duplicate or refused mutation", async () => {
    const { member: actor, client } = await admin()
    const target = await h.signedIn()
    const path = { userId: target.member.id }
    expect((await changeUserRoles({ client, path, body: { roles: ["admin"] } })).response?.status).toBe(204)
    expect((await changeUserRoles({ client, path, body: { roles: ["admin"] } })).response?.status).toBe(204)
    expect((await changeUserRoles({ client, path, body: { roles: ["user"] } })).response?.status).toBe(204)
    expect((await deactivateUser({ client, path })).response?.status).toBe(204)
    expect((await deactivateUser({ client, path })).response?.status).toBe(409)
    expect((await reactivateUser({ client, path })).response?.status).toBe(204)
    const secured = await h.signedInWithTotp()
    expect((await resetTwoFactor({ client, path: { userId: secured.member.id } })).response?.status).toBe(204)
    expect((await resetTwoFactor({ client, path: { userId: secured.member.id } })).response?.status).toBe(409)
    const rows = await logged(actor.id)
    expect(rows.map(({ command }) => command)).toEqual([
      "changeUserRoles",
      "changeUserRoles",
      "deactivateUser",
      "reactivateUser",
      "resetTwoFactor"
    ])
    expect(rows[0]).toMatchObject({
      before: { roles: ["user"] },
      after: { roles: ["user", "admin"] },
      subjectUserId: path.userId
    })
    expect(rows[2]).toMatchObject({ before: { active: true }, after: { active: false } })
    expect(rows[3]).toMatchObject({ before: { active: false }, after: { active: true } })
    expect(rows[4]).toMatchObject({ before: { twoFactorEnabled: true }, after: { twoFactorEnabled: false } })
  })

  test("a refused audit insertion rolls back native mutations, credentials and session revocation", async () => {
    const { member: actor, client, send } = await admin()
    const target = await h.signedIn()
    const path = { userId: target.member.id }
    const creation = await send({ action: "create", ...details, name: "Rollback fixture" })
    expect(creation.status).toBe(200)
    const { credentials } = await creation.json()
    const [original] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, credentials.clientId))
    const originalSessions = await t.db.$count(session, eq(session.userId, target.member.id))
    const beforeCount = (await logged(actor.id)).length

    await t.db.execute(
      sql`create function reject_audit_insert() returns trigger language plpgsql as $$ begin raise exception 'test audit failure'; end; $$`
    )
    await t.db.execute(
      sql`create trigger reject_audit_insert before insert on change_log for each row execute function reject_audit_insert()`
    )
    try {
      expect((await changeUserRoles({ client, path, body: { roles: ["admin"] } })).response?.status).toBe(500)
      expect((await deactivateUser({ client, path })).response?.status).toBe(500)
      const [account] = await t.db.select().from(user).where(eq(user.id, target.member.id))
      expect(account).toMatchObject({ role: "user", banned: false })
      expect(await t.db.$count(session, eq(session.userId, target.member.id))).toBe(originalSessions)
      expect((await send({ action: "rotate", clientId: credentials.clientId })).status).toBe(500)
      expect((await send({ action: "disable", clientId: credentials.clientId, disabled: true })).status).toBe(500)
      expect(
        (await send({ action: "edit", clientId: credentials.clientId, ...details, name: "Should roll back" })).status
      ).toBe(500)
      const [unchanged] = await t.db.select().from(oauthClient).where(eq(oauthClient.clientId, credentials.clientId))
      expect(unchanged).toMatchObject({
        clientSecret: original?.clientSecret,
        disabled: false,
        name: "Rollback fixture"
      })
      expect((await send({ action: "create", ...details, name: "Uncommitted fixture" })).status).toBe(500)
      expect(await t.db.$count(oauthClient, eq(oauthClient.name, "Uncommitted fixture"))).toBe(0)
      expect(
        (
          await send({
            action: "registerResource",
            name: "Rollback API",
            identifier: "https://rollback-api.example.test",
            scopes: ["api:rollback.read"]
          })
        ).status
      ).toBe(500)
      expect(await t.db.$count(oauthResource, eq(oauthResource.name, "Rollback API"))).toBe(0)
      expect((await logged(actor.id)).length).toBe(beforeCount)
    } finally {
      await t.db.execute(sql`drop trigger reject_audit_insert on change_log`)
      await t.db.execute(sql`drop function reject_audit_insert()`)
    }
  })
})

import { afterAll, expect, test } from "bun:test"
import {
  changeAssociationStatus,
  deactivateUser,
  eraseUser,
  getCurrentCapabilities,
  getDeparturePreview,
  importUsers,
  inviteUser,
  listUsers,
  reactivateUser
} from "@csk-hub/api-client"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"
import { captureLogs } from "@test/logs"
import { eq, sql } from "drizzle-orm"
import { associationMembership } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { directMembership, positionAppointment } from "@/core/db/schema/org-structure"
import { appointPosition, createChoir, placeSinger } from "@/features/org-structure"
import { changeAssociationStatusCommand } from "../association"

const database = await createTestDatabase()

function invitee(name = "Invited Ines") {
  return { name, email: `${crypto.randomUUID()}@example.test` }
}

function succeeded<T>(result: { success: true; data: T } | { success: false; error: string }): T {
  if (!result.success) throw new Error(`Expected success, got ${result.error}`)
  return result.data
}

describeWithDatabase("Association membership over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  async function admin() {
    const signedIn = await h.signedIn({ role: "admin" })
    return h.client(signedIn.cookie)
  }

  async function statusOf(client: ReturnType<typeof h.client>, userId: string) {
    return (await listUsers({ client })).data?.items.find((item) => item.id === userId)?.associationStatus
  }

  async function setStatus(
    client: ReturnType<typeof h.client>,
    userId: string,
    status: "active" | "passive" | "former" | null
  ) {
    return changeAssociationStatus({ client, path: { userId }, body: { status } })
  }

  /** A singer in a Choir of their own since 2020, who also became its Dirigent. */
  async function placedSinger(name = "Placed Paula") {
    const choirId = succeeded(
      await createChoir(t.db, {
        name: `Choir ${crypto.randomUUID().slice(0, 8)}`,
        sections: [{ voice: "S" }, { voice: "A" }, { voice: "T" }, { voice: "B" }]
      })
    ).choirId
    const member = await h.signedIn({ name })
    const { sectionId } = succeeded(
      await placeSinger(t.db, { userId: member.member.id, choirId, voice: "B1", startDate: "2020-01-01" })
    )
    const conductor = succeeded(
      await appointPosition(t.db, {
        userId: member.member.id,
        positionCode: PositionCode.Conductor,
        contextGroupId: choirId,
        startDate: "2020-02-01"
      })
    )
    return { ...member, choirId, sectionId, appointmentId: conductor.id }
  }

  test("an existing account has no status, and an invitation makes an Active member unless told otherwise", async () => {
    const client = await admin()
    const existing = await h.createMember()
    const active = await inviteUser({ client, body: invitee() })
    const external = await inviteUser({ client, body: { ...invitee("External Erik"), associationStatus: null } })

    expect(await statusOf(client, existing.id)).toBeNull()
    expect(await statusOf(client, active.data?.id ?? "")).toBe("active")
    expect(await statusOf(client, external.data?.id ?? "")).toBeNull()
  })

  test("an import gives its status to every row, and nobody is invited as Former", async () => {
    const client = await admin()
    const imported = await importUsers({
      client,
      body: { users: [{ row: 2, ...invitee() }], associationStatus: "passive" }
    })
    const [created] = imported.data?.created ?? []
    const createdId = (await listUsers({ client })).data?.items.find((item) => item.email === created?.email)?.id

    expect(await statusOf(client, createdId ?? "")).toBe("passive")
    const refused = await inviteUser({ client, body: { ...invitee(), associationStatus: "former" as never } })
    expect(refused.response?.status).toBe(400)
  })

  test("an import records when each person joined, their own status and where they sing", async () => {
    const client = await admin()
    const { choirId, sectionId } = await placedSinger()
    const active = {
      row: 2,
      ...invitee("Active Agda"),
      joinedAt: "2020-01-15",
      singer: { choirId, voice: "B2" as const }
    }
    const passive = { row: 3, ...invitee("Passive Pia"), associationStatus: "passive" as const }

    const imported = await importUsers({ client, body: { users: [active, passive] } })

    expect(imported.data?.created.map(({ row }) => row)).toEqual([2, 3])
    const users = (await listUsers({ client })).data?.items ?? []
    const agda = users.find(({ email }) => email === active.email)
    expect(agda).toMatchObject({ associationStatus: "active", joinedAt: "2020-01-15" })
    expect(users.find(({ email }) => email === passive.email)?.associationStatus).toBe("passive")

    const userId = agda?.id ?? ""
    const periods = await t.db.select().from(associationMembership).where(eq(associationMembership.userId, userId))
    expect(periods).toMatchObject([{ status: "active", startDate: "2020-01-15", endDate: null }])
    const memberships = await t.db.select().from(directMembership).where(eq(directMembership.userId, userId))
    expect(memberships).toHaveLength(2)
    expect(memberships).toContainEqual(
      expect.objectContaining({ groupId: sectionId, voice: "B2", startDate: "2020-01-15", endDate: null })
    )
  })

  test("a single invitation records when they joined and where they sing", async () => {
    const client = await admin()
    const { choirId, sectionId } = await placedSinger()

    const invited = await inviteUser({
      client,
      body: { ...invitee("Single Siv"), joinedAt: "2021-09-15", singer: { choirId, voice: "B1" } }
    })

    const memberships = await t.db
      .select()
      .from(directMembership)
      .where(eq(directMembership.userId, invited.data?.id ?? ""))
    expect(memberships).toContainEqual(
      expect.objectContaining({ groupId: sectionId, voice: "B1", startDate: "2021-09-15", endDate: null })
    )
  })

  test("a row whose singer can't be placed fails alone and leaves no User behind", async () => {
    using logs = captureLogs()
    const client = await admin()
    const lost = { row: 2, ...invitee("Lost Lo"), singer: { choirId: crypto.randomUUID(), voice: "B1" as const } }
    const other = { row: 3, ...invitee("Other Olle") }

    const imported = await importUsers({ client, body: { users: [lost, other] } })

    expect(imported.data).toMatchObject({ created: [{ row: 3 }], failed: [{ row: 2, error: "UNAVAILABLE" }] })
    expect(await t.db.select().from(user).where(eq(user.email, lost.email))).toEqual([])
    expect(logs.error).toHaveBeenCalledWith("admin.users.create-failed", expect.anything())
  })

  test("Active and Passive members keep their access; Former members and Users without a status can lose it", async () => {
    const client = await admin()
    const member = await h.createMember()
    const path = { userId: member.id }

    for (const status of ["active", "passive"] as const) {
      await setStatus(client, member.id, status)
      const refused = await deactivateUser({ client, path })
      expect(refused.response?.status).toBe(409)
      expect(refused.error).toEqual({ code: "MEMBER_KEEPS_ACCESS" })
    }
    for (const status of ["former", null] as const) {
      await setStatus(client, member.id, status)
      expect((await deactivateUser({ client, path })).response?.status).toBe(204)
      expect((await reactivateUser({ client, path })).response?.status).toBe(204)
    }
  })

  test("the departure preview names what ends, and that the Admin role stays", async () => {
    const client = await admin()
    const singer = await placedSinger()
    await h.setAccount(singer.member.id, { role: "admin" })

    const preview = await getDeparturePreview({ client, path: { userId: singer.member.id } })

    expect(preview.data?.keepsAdminRole).toBe(true)
    expect(preview.data?.memberships.map(({ group, outcome }) => [group.id, outcome]).sort()).toEqual(
      [
        [singer.choirId, "end"],
        [singer.sectionId, "end"]
      ].sort()
    )
    expect(preview.data?.appointments).toEqual([
      expect.objectContaining({ id: singer.appointmentId, positionCode: PositionCode.Conductor, outcome: "end" })
    ])
    expect((await getDeparturePreview({ client, path: { userId: "nobody" } })).response?.status).toBe(404)
  })

  test("a Former member leaves every roster today, keeps signing in, and returns without their old places", async () => {
    const client = await admin()
    const singer = await placedSinger("Leaving Lars")
    const today = stockholmToday()

    expect((await setStatus(client, singer.member.id, "former")).response?.status).toBe(204)

    const memberships = await t.db.select().from(directMembership).where(eq(directMembership.userId, singer.member.id))
    expect(memberships.map(({ endDate }) => endDate)).toEqual([today, today])
    const [appointment] = await t.db
      .select()
      .from(positionAppointment)
      .where(eq(positionAppointment.id, singer.appointmentId))
    expect(appointment?.endDate).toBe(today)
    expect((await getCurrentCapabilities({ client: h.client(singer.cookie) })).response?.status).toBe(200)

    await deactivateUser({ client, path: { userId: singer.member.id } })
    expect((await getCurrentCapabilities({ client: h.client(singer.cookie) })).response?.status).toBe(401)
    expect((await setStatus(client, singer.member.id, "active")).response?.status).toBe(204)
    expect((await h.signIn(singer.member)).response.status).toBe(200)
    const after = await t.db.select().from(directMembership).where(eq(directMembership.userId, singer.member.id))
    expect(after.map(({ endDate }) => endDate)).toEqual([today, today])
  })

  test("refuses a missing User and a member without authority", async () => {
    const client = await admin()
    const member = await h.signedIn()

    const missing = await setStatus(client, "nobody", "active")
    expect(missing.response?.status).toBe(404)
    expect(missing.error).toEqual({ code: "USER_NOT_FOUND" })
    const forbidden = await setStatus(h.client(member.cookie), member.member.id, "former")
    expect(forbidden.response?.status).toBe(403)
    expect(
      await t.db.select().from(associationMembership).where(eq(associationMembership.userId, member.member.id))
    ).toEqual([])
  })

  test("a departure that cannot be recorded with its status changes nothing", async () => {
    const singer = await placedSinger("Rolled back Rut")

    // No command stores a status that ends after today; this one fails the write after the departure has run.
    await t.db.insert(associationMembership).values({
      userId: singer.member.id,
      status: "active",
      startDate: "2020-01-01",
      endDate: "2999-01-01"
    })
    await expect(
      changeAssociationStatusCommand(
        { database: t.db, actorId: "admin", author: { actorId: "admin", actingAsId: null, requestId: "request" } },
        { userId: singer.member.id, status: "former" }
      )
    ).rejects.toThrow()

    const memberships = await t.db.select().from(directMembership).where(eq(directMembership.userId, singer.member.id))
    expect(memberships.map(({ endDate }) => endDate)).toEqual([null, null])
    const [stored] = await t.db.select({ banned: user.banned }).from(user).where(eq(user.id, singer.member.id))
    expect(stored?.banned).toBe(false)
  })

  test("records who changed a status, from what, and whether access came back", async () => {
    const actor = await h.signedIn({ role: "admin" })
    const client = h.client(actor.cookie)
    const member = await h.createMember()
    await deactivateUser({ client, path: { userId: member.id } })

    using logs = captureLogs()
    expect((await setStatus(client, member.id, "active")).response?.status).toBe(204)

    expect(logs.audit).toHaveBeenCalledWith("user.association_status_changed", {
      userId: member.id,
      previous: null,
      status: "active",
      accessRestored: true,
      actorId: actor.member.id
    })
  })

  test("an invitation whose status can't be saved leaves no User behind, so it can be sent again", async () => {
    const client = await admin()
    const person = invitee("Retried Rut")
    using logs = captureLogs()
    await t.db.execute(sql`alter table association_membership rename to association_membership_away`)
    try {
      const failed = await inviteUser({ client, body: { ...person, associationStatus: "active" } })
      expect(failed.response?.ok).toBe(false)
      expect(logs.error).toHaveBeenCalledWith("admin.users.create-failed", expect.anything())
    } finally {
      await t.db.execute(sql`alter table association_membership_away rename to association_membership`)
    }
    expect(await t.db.select().from(user).where(eq(user.email, person.email))).toEqual([])

    const retried = await inviteUser({ client, body: { ...person, associationStatus: "active" } })
    expect(retried.response?.ok).toBe(true)
  })

  test("erasing a placed User ends their Position and keeps their history without them", async () => {
    const client = await admin()
    const { member, appointmentId, sectionId } = await placedSinger("Erased Elsa")
    await deactivateUser({ client, path: { userId: member.id } })

    const erased = await eraseUser({
      client,
      path: { userId: member.id },
      body: { confirmation: `delete ${member.name}` }
    })

    expect(erased.response?.status).toBe(204)
    const [appointment] = await t.db.select().from(positionAppointment).where(eq(positionAppointment.id, appointmentId))
    expect(appointment).toMatchObject({ userId: null, startDate: "2020-02-01", endDate: stockholmToday() })
    const placements = await t.db.select().from(directMembership).where(eq(directMembership.groupId, sectionId))
    expect(placements).toMatchObject([{ userId: null, endDate: stockholmToday() }])
  })
})

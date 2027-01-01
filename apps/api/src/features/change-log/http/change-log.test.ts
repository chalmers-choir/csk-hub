import { afterAll, expect, test } from "bun:test"
import {
  changeAssociationStatus,
  deactivateUser,
  eraseUser,
  importUsers,
  inviteUser,
  type ListChangesData,
  listChanges
} from "@csk-hub/api-client"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { createOrgStructureTestDatabase } from "@test/org-structure"
import { eq } from "drizzle-orm"
import contract from "../../../../openapi.json"
import { session, user } from "@/core/db/schema/auth"
import { changeLog } from "@/core/db/schema/change-log"
import { addDirectMembership, listAppointmentsOfUser, listAssociationPeriods } from "@/features/org-structure"

const database = await createOrgStructureTestDatabase()

const today = stockholmToday()
const yesterday = addDays(today, -1)
const nextYear = currentOrganisationYear(today) + 1

describeWithDatabase("The change log over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  type Session = Awaited<ReturnType<typeof h.signedIn>>

  function asAdmin(name = "Admin") {
    return h.signedIn({ role: "admin", name })
  }

  function send({ cookie }: Session, method: string, path: string, body?: unknown) {
    return h.request(`/api/v1/organisation${path}`, { method, cookie, body })
  }

  async function changesRead({ cookie }: Session, query: ListChangesData["query"] = {}) {
    const { data } = await listChanges({ client: h.client(cookie), query })
    if (!data) throw new Error("The change log could not be read.")
    return data
  }

  /** What is stored about someone, in the order it was written. */
  function stored(userId: string) {
    return t.db.select().from(changeLog).where(eq(changeLog.subjectUserId, userId)).orderBy(changeLog.id)
  }

  test("an entry says who changed what about whom, before and after, and in which request", async () => {
    const admin = await asAdmin("Changing Cilla")
    const choirId = await t.groupId("KK")
    const userId = await t.user("Changed Charlie")
    const placed = await send(admin, "POST", `/choirs/${choirId}/singers`, {
      userId,
      voice: "B1",
      startDate: "2020-01-01"
    })
    expect(placed.status).toBe(204)
    const left = await send(admin, "POST", `/choirs/${choirId}/singers/${userId}/leave`, {
      lastDay: yesterday,
      endAppointments: false
    })
    expect(left.status).toBe(204)

    const { items, nextCursor } = await changesRead(admin, { userId })
    const choir = expect.objectContaining({ type: GroupType.Choir, name: "KK" })
    const section = expect.objectContaining({ type: GroupType.Section, choirName: "KK", sectionVoice: "B" })
    const entry = (change: object) =>
      expect.objectContaining({
        kind: "membership",
        actor: { id: admin.member.id, name: "Changing Cilla" },
        actingAs: null,
        member: { id: userId, name: "Changed Charlie" },
        ...change
      })
    const open = { startDate: "2020-01-01", endDate: null }
    const closed = { startDate: "2020-01-01", endDate: today }
    const from = (group: unknown, state: object) => expect.objectContaining({ group, ...state })
    expect(nextCursor).toBeNull()
    expect(items).toHaveLength(4)
    expect(items.slice(0, 2)).toEqual(
      expect.arrayContaining([
        entry({ before: from(choir, open), after: from(choir, closed) }),
        entry({ before: from(section, { voice: "B1", ...open }), after: from(section, { voice: "B1", ...closed }) })
      ])
    )
    expect(items.slice(2)).toEqual(
      expect.arrayContaining([
        entry({ before: null, after: from(choir, open) }),
        entry({ before: null, after: from(section, open) })
      ])
    )
    expect((await stored(userId)).map(({ command, requestId }) => [command, requestId])).toEqual([
      ["placeSinger", placed.headers.get("x-request-id")],
      ["placeSinger", placed.headers.get("x-request-id")],
      ["leaveChoir", left.headers.get("x-request-id")],
      ["leaveChoir", left.headers.get("x-request-id")]
    ] as [string, string][])
  })

  test("a change of Voice and a corrected placement say what changed", async () => {
    const admin = await asAdmin()
    const choirId = await t.groupId("KK")
    const userId = await t.user()
    const lastOf = async (command: string) => (await stored(userId)).filter((entry) => entry.command === command)
    await send(admin, "POST", `/choirs/${choirId}/singers`, { userId, voice: "B1", startDate: "2020-01-01" })
    await send(admin, "PUT", `/choirs/${choirId}/singers/${userId}/voice`, { voice: "T1", startDate: today })
    const [placement, basses] = await t.membershipsOf(userId)
    expect(basses?.voice).toBe("B1")
    const changed = await lastOf("changeSingerVoice")
    expect(changed).toHaveLength(2)
    expect(changed).toContainEqual(
      expect.objectContaining({
        recordKind: "membership",
        recordId: basses?.id ?? "",
        before: expect.objectContaining({ voice: "B1", startDate: "2020-01-01", endDate: null }),
        after: expect.objectContaining({ voice: "B1", startDate: "2020-01-01", endDate: today })
      })
    )
    expect(changed).toContainEqual(
      expect.objectContaining({
        before: null,
        after: expect.objectContaining({ groupId: await t.groupId("KKT"), voice: "T1", startDate: today })
      })
    )

    const corrected = await send(admin, "PUT", `/choir-placements/${placement?.id}`, {
      choirId,
      startDate: "2020-01-01",
      voices: [
        { startDate: "2020-01-01", voice: "B2" },
        { startDate: today, voice: "T1" }
      ]
    })
    expect(corrected.status).toBe(204)
    expect(await lastOf("correctChoirPlacement")).toMatchObject([
      { recordId: basses?.id ?? "", before: { voice: "B1" }, after: { voice: "B2" } }
    ])

    expect((await send(admin, "DELETE", `/choir-placements/${placement?.id}`)).status).toBe(204)
    const deleted = await lastOf("deleteChoirPlacement")
    expect(deleted.map(({ after }) => after)).toEqual([null, null, null])

    const position = { positionCode: PositionCode.Conductor, contextGroupId: choirId }
    await send(admin, "POST", "/positions", { ...position, userId, startDate: today })
    const appointed = await lastOf("fillPosition")
    expect(appointed.map(({ recordKind }) => recordKind).toSorted()).toEqual(["appointment", "membership"])
    for (const entry of appointed) expect(entry).toMatchObject({ before: null, after: { groupId: choirId } })
  })

  test("a refused command leaves no entry, even after changing something first", async () => {
    const admin = await asAdmin()
    const gigGroup = await t.ongoingGroup(GroupType.GigGroup)
    const [free, member] = [await t.singer("B1"), await t.singer("B1")]
    const joined = await addDirectMembership(t.db, { userId: member, groupId: gigGroup, voice: "B1", startDate: today })
    expect(joined.success).toBe(true)

    const refused = await send(admin, "POST", `/gig-groups/${gigGroup}/refill`, {
      date: today,
      leave: [],
      voices: [],
      join: [free, member].map((userId) => ({ userId, voice: "B1" }))
    })
    expect(refused.status).toBe(409)
    expect([...(await stored(free)), ...(await stored(member))]).toEqual([])
  })

  test("a handover also logs the tenure it ended, and a corrected person loses what another gains", async () => {
    const admin = await asAdmin()
    const [first, second, third] = [await t.singer("B1"), await t.singer("B1"), await t.singer("B1")]
    const contextGroupId = await t.ongoingGroup(GroupType.GigGroup)
    for (const userId of [first, second, third])
      await addDirectMembership(t.db, { userId, groupId: contextGroupId, voice: "B1", startDate: "2020-01-01" })
    const position = { positionCode: PositionCode.GigLeader, contextGroupId }
    const fill = (userId: string, startDate: string) =>
      send(admin, "POST", "/positions", { ...position, userId, startDate })
    expect((await fill(first, "2021-01-01")).status).toBe(204)
    expect((await fill(second, today)).status).toBe(204)

    expect(await stored(first)).toMatchObject([
      { before: null, after: { positionCode: PositionCode.GigLeader, endDate: null } },
      { command: "fillPosition", before: { endDate: null }, after: { endDate: today } }
    ])

    const [tenure] = await listAppointmentsOfUser(t.db, second)
    const corrected = { ...position, userId: third, startDate: today }
    expect((await send(admin, "PUT", `/appointments/${tenure?.id}`, corrected)).status).toBe(204)
    expect((await stored(second)).at(-1)).toMatchObject({ recordId: tenure?.id, after: null })
    expect((await stored(third)).at(-1)).toMatchObject({ recordId: tenure?.id, before: null })
  })

  test("every organisation command in the contract is logged", async () => {
    const admin = await asAdmin()
    const userId = await t.singer("B1", "B2")
    const choirId = await t.groupId("MK")
    const memberships = async (groupId: string) =>
      (await t.membershipsOf(userId)).filter((membership) => membership.groupId === groupId)
    const run = async (method: string, path: string, body?: unknown) => {
      const response = await send(admin, method, path, body)
      expect([path, response.status, await response.text()]).toEqual([path, 204, ""])
    }
    const groupNamed = async (name: string) => t.groupId(name)
    const past = { startDate: "2020-01-01", lastDay: "2020-05-31" }

    await run("POST", `/choirs/${choirId}/singers`, { userId, voice: "B1", startDate: "2022-01-01" })
    await run("PUT", `/choirs/${choirId}/singers/${userId}/voice`, { voice: "B2", startDate: yesterday })
    await run("POST", `/choirs/${choirId}/singers/${userId}/leave`, { lastDay: yesterday })

    await run("POST", `/members/${userId}/choir-placements`, { choirId, ...past, voices: [] })
    const [placement] = (await memberships(choirId)).filter(({ startDate }) => startDate === past.startDate)
    const voices = [{ startDate: past.startDate, voice: "B1" }]
    await run("PUT", `/choir-placements/${placement?.id}`, { choirId, ...past, voices })
    await run("DELETE", `/choir-placements/${placement?.id}`)

    await run("POST", "/groups", { name: "Logged group" })
    const other = await groupNamed("Logged group")
    await run("POST", `/members/${userId}/memberships`, { groupId: other, ...past })
    const [membership] = await memberships(other)
    await run("PUT", `/memberships/${membership?.id}`, { groupId: other, ...past, lastDay: "2020-04-30" })
    await run("DELETE", `/memberships/${membership?.id}`)
    await run("POST", "/group-members", { groupId: other, userIds: [userId], startDate: "2021-01-01" })
    const [current] = await memberships(other)
    await run("POST", `/memberships/${current?.id}/remove`, { lastDay: yesterday })
    await run("PUT", `/groups/${other}/name`, { name: "Logged group renamed" })
    await run("POST", `/groups/${other}/archive`)

    await run("POST", "/gig-groups", { name: "Logged gig" })
    await run("POST", `/gig-groups/${await groupNamed("Logged gig")}/refill`, {
      date: today,
      leave: [],
      voices: [],
      join: [{ userId, voice: "B1" }]
    })

    const tenure = { userId, positionCode: PositionCode.Chair, organisationYear: nextYear }
    const startDate = `${nextYear}-07-01`
    const lastDay = `${nextYear + 1}-06-30`
    await run("POST", "/positions", { ...tenure, startDate })
    const [planned] = await listAppointmentsOfUser(t.db, userId)
    await run("POST", `/appointments/${planned?.id}/end`, {})
    await run("POST", "/appointments", { ...tenure, startDate, lastDay })
    const [recorded] = await listAppointmentsOfUser(t.db, userId)
    const later = { ...tenure, startDate: `${nextYear}-08-01`, lastDay }
    await run("PUT", `/appointments/${recorded?.id}`, later)
    await run("DELETE", `/appointments/${recorded?.id}`)

    await run("POST", `/members/${userId}/association-periods`, { status: "active", ...past })
    const [period] = await listAssociationPeriods(t.db, userId)
    await run("PUT", `/association-periods/${period?.id}`, { status: "passive", ...past })
    await run("DELETE", `/association-periods/${period?.id}`)

    const entries = [{ kind: "choir", choir: "MK", voices: [], ...past, source: "Minutes" }]
    const checked = await send(admin, "POST", `/members/${userId}/history-plan/check`, { entries })
    const { revision } = (await checked.json()) as { revision: string }
    await run("POST", `/members/${userId}/history-plan`, { revision, entries })

    const commands = Object.entries(contract.paths).flatMap(([path, operations]) =>
      path.startsWith("/api/v1/organisation/")
        ? Object.entries(operations as Record<string, { operationId: string }>)
            .filter(([method]) => method !== "get")
            .map(([, { operationId }]) => operationId)
        : []
    )
    const logged = await t.db
      .selectDistinct({ command: changeLog.command })
      .from(changeLog)
      .where(eq(changeLog.actorId, admin.member.id))
    // Checking a plan saves nothing.
    expect(logged.map(({ command }) => command).sort()).toEqual(
      commands.filter((command) => command !== "checkHistoryPlan").sort()
    )
  })

  test("a changed membership status is logged with the places that end, and an invitation with its status", async () => {
    const admin = await asAdmin()
    const client = h.client(admin.cookie)
    const invited = await inviteUser({
      client,
      body: { name: "Invited Ivar", email: `${crypto.randomUUID()}@example.test` }
    })
    const userId = invited.data?.id ?? ""
    expect(await stored(userId)).toMatchObject([
      { command: "inviteUser", recordKind: "association", before: null, after: { status: "active" } }
    ])

    const groupId = await t.ongoingGroup(GroupType.Other)
    await addDirectMembership(t.db, { userId, groupId, startDate: "2020-01-01" })
    await changeAssociationStatus({ client, path: { userId }, body: { status: "former" } })
    const entries = (await stored(userId)).filter(({ command }) => command === "changeAssociationStatus")
    expect(entries).toContainEqual(
      expect.objectContaining({
        groupId,
        before: expect.objectContaining({ endDate: null }),
        after: expect.objectContaining({ endDate: today })
      })
    )
    expect(entries).toContainEqual(
      expect.objectContaining({ before: null, after: expect.objectContaining({ status: "former" }) })
    )
  })

  test("an imported singer's status and placement are logged", async () => {
    const admin = await asAdmin()
    const email = `${crypto.randomUUID()}@example.test`
    const singer = { choirId: await t.groupId("KK"), voice: "B1" as const }
    const { data } = await importUsers({
      client: h.client(admin.cookie),
      body: { users: [{ row: 1, name: "Imported Iris", email, joinedAt: "2020-01-20", singer }] }
    })
    expect(data?.failed).toEqual([])
    const [imported] = await t.db.select({ id: user.id }).from(user).where(eq(user.email, email))
    const entries = await stored(imported?.id ?? "")
    expect(entries.map(({ recordKind }) => recordKind).sort()).toEqual(["association", "membership", "membership"])
    expect(entries.every(({ command, actorId }) => command === "inviteUser" && actorId === admin.member.id)).toBe(true)
  })

  test("only Admins can read it, a page at a time", async () => {
    const admin = await asAdmin()
    const member = await h.signedIn()
    expect((await listChanges({ client: h.client(member.cookie) })).response?.status).toBe(403)
    expect((await listChanges({ client: h.client() })).response?.status).toBe(401)
    const malformed = await listChanges({ client: h.client(admin.cookie), query: { cursor: "x" } })
    expect(malformed.response?.status).toBe(400)

    const userId = await t.user()
    for (const startDate of ["2001-01-01", "2002-01-01", "2003-01-01"])
      await send(admin, "POST", `/members/${userId}/association-periods`, {
        status: "active",
        startDate,
        lastDay: addDays(startDate, 30)
      })
    const first = await changesRead(admin, { userId, limit: 2 })
    expect(first.items.map(({ after }) => after?.startDate)).toEqual(["2003-01-01", "2002-01-01"])
    const rest = await changesRead(admin, { userId, limit: 2, cursor: first.nextCursor ?? undefined })
    expect(rest.items.map(({ after }) => after?.startDate)).toEqual(["2001-01-01"])
    expect(rest.nextCursor).toBeNull()
  })

  test("names the Admin behind an impersonated session, and whom they were signed in as", async () => {
    const behind = await asAdmin("Behind Berit")
    const shown = await asAdmin("Shown Sven")
    await t.db.update(session).set({ impersonatedBy: behind.member.id }).where(eq(session.userId, shown.member.id))
    const userId = await t.user()
    const groupId = await t.ongoingGroup(GroupType.Other)
    await send(shown, "POST", `/members/${userId}/memberships`, { groupId, startDate: "2020-01-01" })

    const { items } = await changesRead(behind, { userId })
    expect(items).toMatchObject([{ actor: { name: "Behind Berit" }, actingAs: { name: "Shown Sven" } }])
  })

  test("erasing someone deletes what is logged about them, and clears them from what they changed", async () => {
    const admin = await asAdmin()
    const client = h.client(admin.cookie)
    const erased = await asAdmin("Erased Erik")
    const userId = erased.member.id
    const other = await t.user()
    const groupId = await t.ongoingGroup(GroupType.Other)
    const membership = { groupId, startDate: "2020-01-01" }
    await send(erased, "POST", `/members/${other}/memberships`, membership)
    await send(admin, "POST", `/members/${userId}/memberships`, membership)
    await send(admin, "POST", `/choirs/${await t.groupId("KK")}/singers`, {
      userId,
      voice: "B1",
      startDate: "2020-01-01"
    })
    expect(await stored(userId)).toHaveLength(3)

    await deactivateUser({ client, path: { userId } })
    const body = { confirmation: "delete Erased Erik" }
    expect((await eraseUser({ client, path: { userId }, body })).response?.status).toBe(204)

    expect(await stored(userId)).toEqual([])
    expect((await changesRead(admin, { userId: other })).items).toMatchObject([{ actor: null, member: { id: other } }])
    const [latest] = (await changesRead(admin)).items
    expect(latest).toMatchObject({ kind: "account", actor: { id: admin.member.id }, member: null, after: null })
    const everything = JSON.stringify(await t.db.select().from(changeLog))
    expect(everything).not.toContain(userId)
  })

  test("the database refuses to change or delete an entry", async () => {
    const userId = await t.user()
    await t.db
      .insert(changeLog)
      .values({ requestId: "r", command: "c", recordKind: "association", subjectUserId: userId })
    const entry = eq(changeLog.subjectUserId, userId)
    await expect(t.db.update(changeLog).set({ command: "d" }).where(entry).execute()).rejects.toThrow()
    await expect(t.db.delete(changeLog).where(entry).execute()).rejects.toThrow()
    await t.db.delete(user).where(eq(user.id, userId))
    expect(await stored(userId)).toEqual([])
  })
})

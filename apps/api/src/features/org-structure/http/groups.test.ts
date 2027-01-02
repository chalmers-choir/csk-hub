import { afterAll, expect, test } from "bun:test"
import { insertMemberships } from "@test/memberships"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { and, eq } from "drizzle-orm"
import { group, positionAppointment } from "@/core/db/schema/org-structure"
import { voiceCapability } from "@/core/db/schema/voice"
import { addDirectMembership } from "../direct-membership"
import { fillPosition } from "../roster-commands"
import { createOrgStructureTestDatabase, expectSuccess } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()

const today = stockholmToday()
const thisYear = currentOrganisationYear(today)

describeWithDatabase("Committees and Other Groups over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  let admin: Awaited<ReturnType<typeof h.signedIn>> | undefined
  async function asAdmin() {
    admin ??= await h.signedIn({ role: "admin", name: "Admin" })
    return admin
  }
  async function post(path: string, body?: unknown) {
    const { cookie } = await asAdmin()
    return h.request(`/api/v1/organisation${path}`, { method: "POST", cookie, body: body ?? {} })
  }
  async function readCommittees(year = thisYear) {
    const { cookie } = await asAdmin()
    const response = await h.request(`/api/v1/organisation/committees?year=${year}`, { cookie })
    expect(response.status).toBe(200)
    return (await response.json()) as {
      year: number
      permissions: { manage: boolean }
      choirs: { name: string }[]
      committees: {
        key: string
        type: string
        groupId: string | null
        name: string | null
        members: { membershipId: string; userId: string }[]
        gaps: { vacant: number; families: string[]; choirs: string[] }
      }[]
    }
  }
  async function expectViolation(response: Response, code: string) {
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ code })
  }

  test("several members are added at once, setting up the year, and one is taken out", async () => {
    const [first, second] = [await t.user(), await t.user()]
    const added = await post("/group-members", {
      type: GroupType.WebTeam,
      organisationYear: thisYear,
      userIds: [first, second],
      startDate: organisationYearPeriod(thisYear).startDate
    })
    expect(added.status).toBe(204)
    const read = await readCommittees()
    expect(read).toMatchObject({ year: thisYear, permissions: { manage: true } })
    expect(read.choirs.map(({ name }) => name)).toEqual(["MK", "DK", "KK"])
    const team = read.committees.find(({ type }) => type === GroupType.WebTeam)
    if (!team?.groupId) throw new Error("Expected the year's Web team.")
    expect(team.members.map(({ userId }) => userId).sort()).toEqual([first, second].sort())

    // A membership that has begun ends after its inclusive last day.
    const membershipId = team.members.find(({ userId }) => userId === first)?.membershipId
    expect((await post(`/memberships/${membershipId}/remove`, { lastDay: today })).status).toBe(204)
    const memberships = await t.membershipsIn(team.groupId)
    expect(memberships.find(({ id }) => id === membershipId)).toMatchObject({ endDate: addDays(today, 1) })
  })

  test("a member who has not begun is removed without a trace", async () => {
    const userId = await t.user()
    const startDate = addDays(today, 5)
    const year = currentOrganisationYear(startDate)
    const added = await post("/group-members", {
      type: GroupType.Archives,
      organisationYear: year,
      userIds: [userId],
      startDate
    })
    expect(added.status).toBe(204)
    const [archives] = await t.db
      .select()
      .from(group)
      .where(and(eq(group.type, GroupType.Archives), eq(group.organisationYear, year)))
    if (!archives) throw new Error("Expected the year's Archives.")
    const [membership] = await t.membershipsIn(archives.id)
    expect((await post(`/memberships/${membership?.id}/remove`)).status).toBe(204)
    expect(await t.membershipsIn(archives.id)).toEqual([])
  })

  test("a request must name its target, a year too far ahead is refused and a Board takes no members", async () => {
    const userId = await t.user()
    expect((await post("/group-members", { userIds: [userId], startDate: today })).status).toBe(400)
    expect(
      (await post("/group-members", { type: GroupType.WebTeam, userIds: [userId], startDate: today })).status
    ).toBe(400)
    expect((await post("/group-members", { groupId: crypto.randomUUID(), userIds: [], startDate: today })).status).toBe(
      400
    )
    const tooFar = thisYear + 2
    await expectViolation(
      await post("/group-members", {
        type: GroupType.Archives,
        organisationYear: tooFar,
        userIds: [userId],
        startDate: organisationYearPeriod(tooFar).startDate
      }),
      "ORGANISATION_YEAR_TOO_FAR_AHEAD"
    )
    await expectViolation(
      await post("/group-members", {
        type: GroupType.Board,
        organisationYear: thisYear,
        userIds: [userId],
        startDate: today
      }),
      "DIRECT_MEMBERSHIP_FORBIDDEN"
    )
  })

  test("a gig group is created, then refilled with joiners, Voice changes and leavers", async () => {
    const choirId = await t.groupId("KK")
    // The type and scope are fixed: forged ones are ignored.
    const created = await post("/gig-groups", {
      name: "Refilled ensemble",
      type: GroupType.Board,
      choirId,
      organisationYear: thisYear + 40
    })
    expect(created.status).toBe(204)
    const [row] = await t.db.select().from(group).where(eq(group.name, "Refilled ensemble"))
    expect(row).toMatchObject({ type: GroupType.GigGroup, choirId: null, organisationYear: null, active: true })
    const groupId = row?.id as string
    const { cookie } = await asAdmin()
    const read = async () => {
      const response = await h.request(`/api/v1/organisation/gig-groups/${groupId}`, { cookie })
      expect(response.status).toBe(200)
      return (await response.json()) as {
        today: string
        permissions: { manage: boolean }
        gigGroup: {
          name: string
          active: boolean
          members: { membershipId: string; userId: string; voice: string }[]
          leader: { positionCode: string; holders: unknown[] }
        }
      }
    }
    const refill = (body: Record<string, unknown>) =>
      post(`/gig-groups/${groupId}/refill`, { date: today, leave: [], voices: [], join: [], ...body })

    const [leaver, joiner] = [await t.singer("S1", "S2"), await t.singer("A1")]
    const started = addDays(today, -30)
    const joined = await refill({
      date: started,
      join: [
        { userId: leaver, voice: "S1" },
        { userId: joiner, voice: "A1" }
      ]
    })
    expect(joined.status).toBe(204)
    const membershipId = (await read()).gigGroup.members.find(({ userId }) => userId === leaver)?.membershipId
    expect((await refill({ voices: [{ membershipId, voice: "S2" }] })).status).toBe(204)
    expect(await read()).toMatchObject({
      today,
      permissions: { manage: true },
      gigGroup: { name: "Refilled ensemble", leader: { positionCode: "gigledare", holders: [] } }
    })
    expect((await read()).gigGroup.members).toContainEqual(expect.objectContaining({ userId: leaver, voice: "S2" }))

    // One refused change leaves the whole line-up as it was.
    await expectViolation(
      await refill({ leave: [membershipId], join: [{ userId: await t.user(), voice: "B1" }] }),
      "VOICE_NOT_SUNG_BY_MEMBER"
    )
    expect((await read()).gigGroup.members).toHaveLength(2)
    expect((await refill({ leave: [membershipId] })).status).toBe(204)
    expect(await t.membersOn(groupId, today)).toMatchObject([{ userId: joiner, voice: "A1" }])
    // Departure keeps the history.
    expect(await t.membersOn(groupId, addDays(today, -1))).toHaveLength(2)
    expect((await refill({ join: [{ userId: "someone", voice: "B" }] })).status).toBe(400)

    const list = await h.request("/api/v1/organisation/gig-groups", { cookie })
    expect(list.status).toBe(200)
    expect(((await list.json()) as { gigGroups: unknown[] }).gigGroups).toContainEqual({
      id: groupId,
      name: "Refilled ensemble",
      active: true,
      voices: ["A1"]
    })
  })

  test("only a gig group has a gig group page", async () => {
    const { cookie } = await asAdmin()
    for (const id of [crypto.randomUUID(), await t.groupId("KK")]) {
      const response = await h.request(`/api/v1/organisation/gig-groups/${id}`, { cookie })
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({ code: "NOT_FOUND" })
    }
    expect((await h.request("/api/v1/organisation/gig-groups/not-an-id", { cookie })).status).toBe(400)
  })

  test("an Other Group is created, renamed and archived, keeping its members' history", async () => {
    expect((await post("/groups", { name: " " })).status).toBe(400)
    // Only a named committee has a type to choose.
    expect((await post("/groups", { name: "Forged", type: GroupType.Board })).status).toBe(400)
    expect((await post("/groups", { name: "Other from HTTP" })).status).toBe(204)
    const [row] = await t.db.select().from(group).where(eq(group.name, "Other from HTTP"))
    expect(row).toMatchObject({ type: GroupType.Other, choirId: null, organisationYear: null, active: true })
    const groupId = row?.id as string
    const { cookie } = await asAdmin()
    const rename = (name: string) =>
      h.request(`/api/v1/organisation/groups/${groupId}/name`, { method: "PUT", cookie, body: { name } })
    expect((await rename("")).status).toBe(400)
    expect((await rename("Renamed from HTTP")).status).toBe(204)

    const userId = await t.user()
    expect((await post("/group-members", { groupId, userIds: [userId], startDate: addDays(today, -30) })).status).toBe(
      204
    )
    expect((await post(`/groups/${groupId}/archive`)).status).toBe(204)
    await expectViolation(await post(`/groups/${groupId}/archive`), "GROUP_ARCHIVED")
    await expectViolation(await post(`/groups/${await t.groupId("KKB")}/archive`), "SECTION_ARCHIVED_WITH_CHOIR")
    const [archived] = await t.db.select().from(group).where(eq(group.id, groupId))
    expect(archived).toMatchObject({ name: "Renamed from HTTP", active: false })
    expect(await t.membershipsIn(groupId)).toMatchObject([{ userId, endDate: null }])
    expect((await readCommittees()).committees.some((committee) => committee.groupId === groupId)).toBe(false)
  })

  test("gigmasters manage all gig groups without receiving broader organisation authority", async () => {
    const choir = await t.groupId("MK")
    const coordinator = await h.signedIn({ name: "Choir gigmaster" })
    const boardCoordinator = await h.signedIn({ name: "Organisation gigmaster" })
    const conductor = await h.signedIn({ name: "Conductor" })
    const committeeMember = await h.signedIn({ name: "Committee member" })
    await insertMemberships(t.db, { userId: coordinator.member.id, groupId: choir, startDate: today })
    await insertMemberships(t.db, { userId: conductor.member.id, groupId: choir, startDate: today })
    const appointment = expectSuccess(
      await fillPosition(t.db, {
        userId: coordinator.member.id,
        positionCode: PositionCode.ChoirGigCoordinator,
        contextGroupId: choir,
        organisationYear: thisYear,
        startDate: today
      })
    )
    const boardAppointment = expectSuccess(
      await fillPosition(t.db, {
        userId: boardCoordinator.member.id,
        positionCode: PositionCode.OrganisationGigCoordinator,
        organisationYear: thisYear,
        startDate: today
      })
    )
    const conductorAppointment = expectSuccess(
      await fillPosition(t.db, {
        userId: conductor.member.id,
        positionCode: PositionCode.Conductor,
        contextGroupId: choir,
        startDate: today
      })
    )
    expectSuccess(
      await addDirectMembership(t.db, {
        userId: committeeMember.member.id,
        groupId: await t.groupIdOfType(GroupType.GigCommittee),
        startDate: today
      })
    )
    const permissions = async (cookie: string) => {
      const response = await h.request("/api/v1/me/capabilities", { cookie })
      expect(response.status).toBe(200)
      return ((await response.json()) as { permissions: Record<string, unknown> }).permissions
    }
    expect(await permissions(coordinator.cookie)).toMatchObject({
      admin: false,
      manageOrganisation: false,
      manageGigGroups: true,
      scheduleRehearsals: false,
      officialEventTypes: ["Gig"]
    })
    expect(await permissions(boardCoordinator.cookie)).toMatchObject({
      admin: false,
      manageOrganisation: false,
      manageGigGroups: true,
      scheduleRehearsals: true,
      officialEventTypes: ["Gig", "Körmöte", "Social", "Rehearsal", "Rephelg"]
    })
    expect(await permissions(conductor.cookie)).toMatchObject({
      admin: false,
      manageGigGroups: false,
      scheduleRehearsals: true,
      officialEventTypes: ["Rehearsal", "Rephelg"]
    })
    expect(await permissions(committeeMember.cookie)).toMatchObject({ admin: false, manageGigGroups: false })
    const request = (path: string, method = "GET", body?: unknown, cookie = coordinator.cookie) =>
      h.request(`/api/v1/organisation${path}`, { cookie, method, body })
    const name = "Gigmaster ensemble"
    expect((await request("/gig-groups", "POST", { name })).status).toBe(204)
    const gigGroupId = await t.groupId(name)
    expect((await request("/gig-groups")).status).toBe(200)
    expect((await request(`/gig-groups/${gigGroupId}`, "GET", undefined, boardCoordinator.cookie)).status).toBe(200)
    expect((await request(`/groups/${gigGroupId}/name`, "PUT", { name: "Gigmaster ensemble renamed" })).status).toBe(
      204
    )

    const singer = await h.signedIn({ name: "Gig leader" })
    await t.db.insert(voiceCapability).values({ userId: singer.member.id, voice: "B1" })
    expect(
      (
        await request(`/gig-groups/${gigGroupId}/refill`, "POST", {
          date: today,
          leave: [],
          voices: [],
          join: [{ userId: singer.member.id, voice: "B1" }]
        })
      ).status
    ).toBe(204)
    expect(
      (
        await request("/positions", "POST", {
          userId: singer.member.id,
          positionCode: PositionCode.GigLeader,
          contextGroupId: gigGroupId,
          startDate: today
        })
      ).status
    ).toBe(204)
    const [leader] = await t.db
      .select()
      .from(positionAppointment)
      .where(eq(positionAppointment.userId, singer.member.id))
    expect(leader?.positionCode).toBe(PositionCode.GigLeader)
    expect((await request("/gig-groups", "GET", undefined, singer.cookie)).status).toBe(403)
    expect((await request("/gig-groups", "GET", undefined, committeeMember.cookie)).status).toBe(403)
    expect((await request("/gig-groups", "GET", undefined, conductor.cookie)).status).toBe(403)
    expect((await request(`/appointments/${leader?.id}/end`, "POST", {})).status).toBe(204)

    const denied: [string, string, unknown?][] = [
      ["/board", "GET"],
      ["/committees", "GET"],
      ["/choirs", "GET"],
      ["/choir-positions", "GET"],
      ["/groups", "POST", { name: "Forged other group" }],
      [`/groups/${choir}/name`, "PUT", { name: "Forged choir" }],
      [`/groups/${choir}/archive`, "POST"],
      [`/gig-groups/${choir}/refill`, "POST", { date: today, leave: [], voices: [], join: [] }],
      ["/group-members", "POST", { groupId: gigGroupId, userIds: [singer.member.id], startDate: today }],
      [
        "/positions",
        "POST",
        { userId: singer.member.id, positionCode: PositionCode.Conductor, contextGroupId: choir, startDate: today }
      ],
      [
        "/positions",
        "POST",
        { userId: singer.member.id, positionCode: PositionCode.GigLeader, contextGroupId: choir, startDate: today }
      ],
      [`/appointments/${conductorAppointment.id}/end`, "POST", {}],
      [`/appointments/${boardAppointment.id}/end`, "POST", {}],
      [`/groups/${gigGroupId}/history`, "GET"]
    ]
    for (const [path, method, body] of denied)
      expect([path, (await request(path, method, body)).status]).toEqual([path, 403])
    expect((await h.request("/api/v1/admin/overview", { cookie: coordinator.cookie })).status).toBe(403)
    expect((await request(`/groups/${gigGroupId}/archive`, "POST")).status).toBe(204)
    // Removing the appointment takes effect on the next request, including an existing session.
    await t.db.delete(positionAppointment).where(eq(positionAppointment.id, appointment.id))
    expect((await permissions(coordinator.cookie)).manageGigGroups).toBe(false)
    expect((await request("/gig-groups")).status).toBe(403)
  })

  test("a non-Admin is refused every committee, gig group and history operation before their input is read", async () => {
    const member = await h.signedIn()
    const someId = crypto.randomUUID()
    const calls: [string, string][] = [
      ["GET", "/committees"],
      ["POST", "/group-members"],
      ["POST", `/memberships/${someId}/remove`],
      ["POST", "/groups"],
      ["PUT", `/groups/${someId}/name`],
      ["POST", `/groups/${someId}/archive`],
      ["GET", "/gig-groups"],
      ["GET", `/gig-groups/${someId}`],
      ["POST", "/gig-groups"],
      ["POST", `/gig-groups/${someId}/refill`],
      ["GET", `/groups/${someId}/history`],
      ["POST", `/groups/${someId}/memberships`],
      ["PUT", `/memberships/${someId}`],
      ["POST", "/appointments"],
      ["PUT", `/appointments/${someId}`]
    ]
    const groups = await t.db.select().from(group)
    for (const [method, path] of calls) {
      const url = `/api/v1/organisation${path}`
      const body = method === "GET" ? undefined : {}
      const response = await h.request(url, { method, cookie: member.cookie, body })
      expect([path, response.status]).toEqual([path, 403])
      expect(await response.json()).toEqual({ code: "FORBIDDEN" })
      expect((await h.request(url, { method, body })).status).toBe(401)
    }
    expect(await t.db.select().from(group)).toHaveLength(groups.length)
  })
})

import { afterAll, expect, test } from "bun:test"
import { recordChoirPlacement } from "../choir-placements"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import {
  currentOrganisationYear,
  GroupType,
  organisationYearPeriod,
  PositionCode
} from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { appointPosition } from "../appointments"
import { createOrganisationGroup } from "../group-management"
import { listAppointmentsOfUser } from "../read-models/user-records"
import { createOrgStructureTestDatabase, expectSuccess } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()

const today = stockholmToday()
const thisYear = currentOrganisationYear(today)

describeWithDatabase("Organisation admin over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  let admin: Awaited<ReturnType<typeof h.signedIn>> | undefined
  async function asAdmin() {
    admin ??= await h.signedIn({ role: "admin", name: "Admin" })
    return admin
  }

  test("a non-Admin is refused every organisation read and command, before their input is read", async () => {
    const member = await h.signedIn()
    const someId = crypto.randomUUID()
    const calls: [string, string, unknown?][] = [
      ["GET", "/api/v1/organisation/choirs"],
      ["GET", `/api/v1/organisation/board?year=${thisYear}`],
      ["GET", "/api/v1/organisation/choir-positions"],
      ["POST", `/api/v1/organisation/choirs/${someId}/singers`, {}],
      ["PUT", `/api/v1/organisation/choirs/${someId}/singers/${someId}/voice`, {}],
      ["POST", `/api/v1/organisation/choirs/${someId}/singers/${someId}/leave`, {}],
      ["POST", "/api/v1/organisation/positions", {}],
      ["POST", `/api/v1/organisation/appointments/${someId}/end`, {}],
      ["GET", "/api/v1/admin/overview"]
    ]
    for (const [method, path, body] of calls) {
      const response = await h.request(path, { method, cookie: member.cookie, body })
      expect([path, response.status]).toEqual([path, 403])
      expect(await response.json()).toEqual({ code: "FORBIDDEN" })
      expect((await h.request(path, { method, body })).status).toBe(401)
    }
  })

  test("an Admin reads the Choirs with their Sections, everyone to place, and today", async () => {
    const { cookie } = await asAdmin()
    const response = await h.request("/api/v1/organisation/choirs", { cookie })
    expect(response.status).toBe(200)
    const body = (await response.json()) as {
      today: string
      choirs: { name: string; sections: { name: string; voice: string }[] }[]
      people: { name: string }[]
      dependents: unknown[]
      permissions: { manage: boolean }
    }
    expect(body.today).toBe(today)
    expect(body.choirs.map(({ name }) => name)).toEqual(["MK", "DK", "KK"])
    expect(body.choirs[2]?.sections.map(({ name }) => name)).toEqual(["KKS", "KKA", "KKT", "KKB"])
    expect(body.people.map(({ name }) => name)).toContain("Admin")
    expect(body.permissions).toEqual({ manage: true })
  })

  test("singers are placed, change Voice and leave; ending a Position must be acknowledged", async () => {
    const { cookie } = await asAdmin()
    const userId = await t.user()
    const sectionId = await t.groupId("KKB")
    const choirId = await t.groupId("KK")
    const place = async (user: string, voice: string, choir: string) =>
      h.request(`/api/v1/organisation/choirs/${choir}/singers`, {
        cookie,
        body: { userId: user, voice, startDate: "2024-08-01" }
      })
    expect((await place(userId, "B2", choirId)).status).toBe(204)
    expect(await t.membersOn(sectionId, "2024-09-01")).toMatchObject([{ userId, voice: "B2" }])
    const refused = await place(await t.user(), "S1", await t.groupId("MK"))
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ code: "VOICE_NOT_SUNG_IN_CHOIR" })
    expect((await place(userId, "B9", choirId)).status).toBe(400)

    const voice = await h.request(`/api/v1/organisation/choirs/${choirId}/singers/${userId}/voice`, {
      method: "PUT",
      cookie,
      body: { voice: "B1", startDate: "2025-01-01" }
    })
    expect(voice.status).toBe(204)
    expect(await t.membersOn(sectionId, "2025-01-02")).toMatchObject([{ userId, voice: "B1" }])

    expectSuccess(await createOrganisationGroup(t.db, { type: GroupType.ParentsMeeting }))
    expectSuccess(
      await appointPosition(t.db, {
        userId,
        positionCode: PositionCode.SectionParent,
        contextGroupId: sectionId,
        startDate: "2025-02-01"
      })
    )
    const leave = (body: Record<string, unknown>) =>
      h.request(`/api/v1/organisation/choirs/${choirId}/singers/${userId}/leave`, { cookie, body })
    const kept = await leave({ lastDay: "2025-06-01" })
    expect(kept.status).toBe(409)
    expect(await kept.json()).toEqual({ code: "MEMBERSHIP_DEPENDENCY" })
    expect((await leave({ lastDay: "2025-06-01", endAppointments: true })).status).toBe(204)
    expect(await t.membersOn(choirId, "2025-06-01")).toMatchObject([{ userId }])
    expect(await t.membersOn(choirId, "2025-06-02")).toEqual([])
    expect(await t.membersOn(sectionId, "2025-06-02")).toEqual([])
    expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([{ endDate: "2025-06-02" }])
  })

  test("leaving a Choir accepts the last day of an already bounded membership", async () => {
    const { cookie } = await asAdmin()
    const userId = await t.user()
    const choirId = await t.groupId("MK")
    const sectionId = await t.groupId("MKB1")
    const lastDay = addDays(today, 10)
    const endDate = addDays(lastDay, 1)
    expectSuccess(
      await recordChoirPlacement(t.db, {
        userId,
        choirId,
        startDate: today,
        endDate,
        voices: [{ startDate: today, voice: "B1" }]
      })
    )
    const response = await h.request(`/api/v1/organisation/choirs/${choirId}/singers/${userId}/leave`, {
      cookie,
      body: { lastDay }
    })
    expect(response.status).toBe(204)
    for (const groupId of [choirId, sectionId]) {
      expect(await t.membersOn(groupId, lastDay)).toContainEqual(expect.objectContaining({ userId }))
      expect(await t.membersOn(groupId, endDate)).not.toContainEqual(expect.objectContaining({ userId }))
    }
  })

  test("a Board Position is planned, swapped and cleared for next year, and one who has begun is vacated", async () => {
    const { cookie } = await asAdmin()
    const [first, second] = [await t.user(), await t.user()]
    const nextYear = thisYear + 1
    const fill = (userId: string, extra: Record<string, unknown> = {}) =>
      h.request("/api/v1/organisation/positions", {
        cookie,
        body: {
          userId,
          positionCode: PositionCode.Treasurer,
          organisationYear: nextYear,
          startDate: organisationYearPeriod(nextYear).startDate,
          ...extra
        }
      })
    const end = (appointmentId: string, body: Record<string, unknown> = {}) =>
      h.request(`/api/v1/organisation/appointments/${appointmentId}/end`, { cookie, body })

    expect((await fill(first)).status).toBe(204)
    const unnamed = await fill(second)
    expect(unnamed.status).toBe(409)
    expect(await unnamed.json()).toEqual({ code: "PERIOD_CONFLICT" })
    const [planned] = await listAppointmentsOfUser(t.db, first)
    if (!planned) throw new Error("Expected the planned holder.")
    expect((await fill(second, { replaces: planned.id })).status).toBe(204)
    expect(await listAppointmentsOfUser(t.db, first)).toEqual([])
    const [swapped] = await listAppointmentsOfUser(t.db, second)
    if (!swapped) throw new Error("Expected the swapped holder.")
    expect((await end(swapped.id)).status).toBe(204)
    expect(await listAppointmentsOfUser(t.db, second)).toEqual([])

    const yearStart = organisationYearPeriod(thisYear).startDate
    expect((await fill(first, { organisationYear: thisYear, startDate: yearStart })).status).toBe(204)
    const [held] = await listAppointmentsOfUser(t.db, first)
    if (!held) throw new Error("Expected the current holder.")
    const begun = await end(held.id)
    expect(begun.status).toBe(409)
    expect(await begun.json()).toEqual({ code: "PERIOD_CONFLICT" })
    expect((await end(held.id, { lastDay: today })).status).toBe(204)
    expect(await listAppointmentsOfUser(t.db, first)).toMatchObject([{ endDate: addDays(today, 1) }])

    const board = await h.request(`/api/v1/organisation/board?year=${thisYear}`, { cookie })
    expect(board.status).toBe(200)
    const read = (await board.json()) as {
      year: number
      years: number[]
      setUp: boolean
      slots: { positionCode: string; holders: { userId: string; endDate: string | null }[] }[]
      helpers: Record<string, unknown[]>
    }
    expect(read).toMatchObject({ year: thisYear, setUp: true })
    expect(read.years).toEqual(expect.arrayContaining([thisYear, nextYear]))
    expect(read.slots).toHaveLength(8)
    expect(read.slots.find(({ positionCode }) => positionCode === PositionCode.Treasurer)?.holders).toMatchObject([
      { userId: first, endDate: addDays(today, 1) }
    ])
  })

  test("a year beyond the next is refused, and a year out of reach reads as the current one", async () => {
    const { cookie } = await asAdmin()
    const tooFar = thisYear + 2
    const response = await h.request("/api/v1/organisation/positions", {
      cookie,
      body: {
        userId: await t.user(),
        positionCode: PositionCode.Chair,
        organisationYear: tooFar,
        startDate: organisationYearPeriod(tooFar).startDate
      }
    })
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ code: "ORGANISATION_YEAR_TOO_FAR_AHEAD" })
    const board = await h.request(`/api/v1/organisation/board?year=${tooFar}`, { cookie })
    expect(((await board.json()) as { year: number }).year).toBe(thisYear)
  })

  test("Choir positions show this year's and next year's holders, and the overview counts what is missing", async () => {
    const { cookie } = await asAdmin()
    const singer = await t.user("Placed singer")
    const choirId = await t.groupId("DK")
    expect(
      (
        await h.request(`/api/v1/organisation/choirs/${choirId}/singers`, {
          cookie,
          body: { userId: singer, voice: "S1", startDate: today }
        })
      ).status
    ).toBe(204)
    const before = (await (await h.request("/api/v1/admin/overview", { cookie })).json()) as {
      attention: { unplaced: number; choirPositions: number }
    }
    const fill = await h.request("/api/v1/organisation/positions", {
      cookie,
      body: { userId: singer, positionCode: PositionCode.MusicLibrarian, contextGroupId: choirId, startDate: today }
    })
    expect(fill.status).toBe(204)
    const after = (await (await h.request("/api/v1/admin/overview", { cookie })).json()) as typeof before
    expect(after.attention.choirPositions).toBe(before.attention.choirPositions - 1)
    expect(after.attention.unplaced).toBe(before.attention.unplaced)

    const positions = await h.request("/api/v1/organisation/choir-positions", { cookie })
    expect(positions.status).toBe(200)
    const read = (await positions.json()) as {
      slots: { positionCode: string; contextGroupId: string; holders: { userId: string }[] }[]
      nextSlots: { organisationYear: number }[]
      parents: unknown[]
    }
    expect(
      read.slots.find(
        ({ positionCode, contextGroupId }) => positionCode === PositionCode.MusicLibrarian && contextGroupId === choirId
      )?.holders
    ).toMatchObject([{ userId: singer }])
    expect(read.nextSlots.every(({ organisationYear }) => organisationYear === thisYear + 1)).toBe(true)
    expect(read.parents.length).toBeGreaterThan(0)
  })

  test("the overview counts a new User as unplaced", async () => {
    const { cookie } = await asAdmin()
    const read = async () =>
      ((await (await h.request("/api/v1/admin/overview", { cookie })).json()) as { attention: { unplaced: number } })
        .attention.unplaced
    const before = await read()
    await h.createMember({ name: "Newcomer" })
    expect(await read()).toBe(before + 1)
  })
})

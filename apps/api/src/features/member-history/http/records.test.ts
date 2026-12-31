import { afterAll, expect, test } from "bun:test"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { addDirectMembership } from "../direct-membership"
import { archiveGroup, createChoir } from "../group-management"
import { listAppointmentsOfUser } from "../read-models/user-records"
import { createOrgStructureTestDatabase, expectSuccess } from "../test-support"

const database = await createOrgStructureTestDatabase()

const today = stockholmToday()
const thisYear = currentOrganisationYear(today)
/** A finished year, so its records are history whenever the tests run. */
const pastYear = thisYear - 2
const inPast = (monthDay: string, offset = 0) => `${pastYear + offset}-${monthDay}`

describeWithDatabase("Recording and correcting history over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  let admin: Awaited<ReturnType<typeof h.signedIn>> | undefined
  async function asAdmin() {
    admin ??= await h.signedIn({ role: "admin", name: "Admin" })
    return admin
  }
  async function send(method: "POST" | "PUT", path: string, body: unknown) {
    const { cookie } = await asAdmin()
    return h.request(`/api/v1/organisation${path}`, { method, cookie, body })
  }
  async function expectViolation(response: Response, code: string) {
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ code })
  }

  test("a membership is corrected with inclusive dates; a refused correction changes nothing", async () => {
    const archives = await t.annualGroup(GroupType.Archives, pastYear)
    const userId = await t.user("Archivist")
    expectSuccess(
      await addDirectMembership(t.db, {
        userId,
        groupId: archives,
        startDate: inPast("09-01"),
        endDate: inPast("07-01", 1)
      })
    )
    const [membership] = await t.membershipsIn(archives)
    const correct = (startDate: string, lastDay: string) =>
      send("PUT", `/memberships/${membership?.id}`, { groupId: archives, startDate, lastDay })
    expect((await correct(inPast("10-01"), inPast("05-31", 1))).status).toBe(204)
    await expectViolation(await correct(inPast("10-01"), inPast("07-01", 1)), "PERIOD_CONFLICT")
    expect(await t.membershipsIn(archives)).toMatchObject([
      { id: membership?.id, startDate: inPast("10-01"), endDate: inPast("06-01", 1) }
    ])
  })

  test("a past placement can be corrected into an archived sibling Section, a future one cannot", async () => {
    expectSuccess(
      await createChoir(t.db, {
        name: "ArchivedChoir",
        sections: [{ voice: "S" }, { voice: "A" }, { voice: "T" }, { voice: "B" }]
      })
    )
    const choirId = await t.groupId("ArchivedChoir")
    const source = await t.groupId("ArchivedChoirS")
    const destination = await t.groupId("ArchivedChoirB")
    const userId = await t.user("Historical placement")
    const membership = expectSuccess(
      await addDirectMembership(t.db, {
        userId,
        groupId: source,
        voice: "S1",
        startDate: "2020-01-01",
        endDate: "2020-07-01"
      })
    )
    expectSuccess(await archiveGroup(t.db, choirId))
    const correct = (startDate: string, lastDay: string) =>
      send("PUT", `/memberships/${membership.id}`, { groupId: destination, startDate, lastDay, voice: "B1" })
    expect((await correct("2020-01-01", "2020-06-30")).status).toBe(204)
    const corrected = { groupId: destination, voice: "B1", startDate: "2020-01-01", endDate: "2020-07-01" }
    expect(await t.membershipsIn(destination)).toMatchObject([corrected])
    await expectViolation(await correct(addDays(today, 30), addDays(today, 60)), "GROUP_ARCHIVED")
    expect(await t.membershipsIn(destination)).toMatchObject([corrected])
  })

  test("annual tenures are recorded and corrected within their year, without replacing anyone", async () => {
    const board = await t.annualGroup(GroupType.Board, pastYear)
    const [first, next] = [await t.user(), await t.user()]
    const tenure = {
      positionCode: PositionCode.Chair,
      contextGroupId: board,
      organisationYear: pastYear,
      startDate: inPast("08-01"),
      lastDay: inPast("06-30", 1)
    }
    expect((await send("POST", "/appointments", { ...tenure, userId: first })).status).toBe(204)
    await expectViolation(
      await send("POST", "/appointments", { ...tenure, userId: next, startDate: inPast("02-01", 1) }),
      "POSITION_TAKEN"
    )
    const [recorded] = (await listAppointmentsOfUser(t.db, first)).filter(
      ({ positionCode }) => positionCode === PositionCode.Chair
    )
    const correct = (body: Record<string, unknown>) =>
      send("PUT", `/appointments/${recorded?.id}`, { ...tenure, userId: next, ...body })
    expect((await correct({ lastDay: inPast("01-31", 1) })).status).toBe(204)
    expect((await listAppointmentsOfUser(t.db, first)).map(({ positionCode }) => positionCode)).toEqual([])
    const corrected = await listAppointmentsOfUser(t.db, next)
    expect(corrected).toMatchObject([{ id: recorded?.id, endDate: inPast("02-01", 1) }])
    for (const body of [{ lastDay: inPast("07-01", 1) }, { lastDay: undefined }, { organisationYear: undefined }])
      await expectViolation(await correct(body), "PERIOD_CONFLICT")
    expect(await listAppointmentsOfUser(t.db, next)).toEqual(corrected)
  })

  test("fluid tenures are corrected without changing singer Membership, and a refused edit is atomic", async () => {
    const choir = await t.groupId("MK")
    const otherChoir = await t.groupId("DK")
    const userId = await t.user()
    expectSuccess(await addDirectMembership(t.db, { userId, groupId: choir, startDate: inPast("01-01") }))
    // A year is ignored for a fluid Position.
    expect(
      (
        await send("POST", "/appointments", {
          userId,
          positionCode: PositionCode.Conductor,
          contextGroupId: choir,
          organisationYear: pastYear,
          startDate: inPast("06-15")
        })
      ).status
    ).toBe(204)
    const [appointment] = await listAppointmentsOfUser(t.db, userId)
    expect(appointment).toMatchObject({ positionCode: PositionCode.Conductor, endDate: null })
    const correct = (body: Record<string, unknown>) =>
      send("PUT", `/appointments/${appointment?.id}`, {
        userId,
        positionCode: PositionCode.MusicLibrarian,
        contextGroupId: choir,
        startDate: inPast("07-01"),
        ...body
      })
    expect((await correct({})).status).toBe(204)
    const librarian = { positionCode: PositionCode.MusicLibrarian, startDate: inPast("07-01"), endDate: null }
    expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([librarian])
    await expectViolation(
      await correct({ positionCode: PositionCode.Conductor, contextGroupId: otherChoir }),
      "MEMBERSHIP_DEPENDENCY"
    )
    expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([librarian])

    expect((await correct({ lastDay: inPast("12-31") })).status).toBe(204)
    expect(await t.membershipsOf(userId)).toMatchObject([{ groupId: choir, startDate: inPast("01-01"), endDate: null }])
  })
})

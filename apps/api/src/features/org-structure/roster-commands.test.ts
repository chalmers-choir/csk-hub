import { afterAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eq } from "drizzle-orm"
import { group } from "@/core/db/schema/org-structure"
import { appointPosition, cancelPreparedAppointment, endAppointment } from "./appointments"
import { addDirectMembership } from "./direct-membership"
import { createOrganisationGroup } from "./group-management"
import { listAppointmentsOfUser } from "./read-models/user-records"
import { addGroupMembers, fillPosition, refillGigGroup } from "./roster-commands"
import { placeSinger } from "./singers"
import { createOrgStructureTestDatabase, expectSuccess, refusal, uniqueName } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()
afterAll(() => database?.drop())

describe.skipIf(!database)("filling a year", () => {
  const t = database as NonNullable<typeof database>
  const TODAY = "2060-11-25"

  const groupsOf = (year: number) => t.db.select().from(group).where(eq(group.organisationYear, year))

  test("the first planned holder sets up the year, and a change of mind swaps them", async () => {
    const [first, second] = [await t.user(), await t.user()]
    expect(await groupsOf(2061)).toEqual([])
    const input = { positionCode: PositionCode.Chair, organisationYear: 2061, startDate: "2061-07-01" }
    const planned = expectSuccess(await fillPosition(t.db, { ...input, userId: first }, TODAY))
    expect((await groupsOf(2061)).map(({ type }) => type)).toContain(GroupType.RecruitmentCommittee)

    expect(await fillPosition(t.db, { ...input, userId: second }, TODAY)).toEqual(refusal("period-conflict"))
    expectSuccess(await fillPosition(t.db, { ...input, userId: second, replaces: planned.id }, TODAY))
    expect(await listAppointmentsOfUser(t.db, first)).toEqual([])
    expect(await listAppointmentsOfUser(t.db, second)).toMatchObject([
      { startDate: "2061-07-01", endDate: "2062-07-01" }
    ])
  })

  test("swapping or cancelling a planned Dirigent only removes membership created for that plan", async () => {
    const choirId = await t.groupId("DK")
    const [outsider, member] = [await t.user(), await t.user()]
    const startDate = "2061-01-01"
    const slot = { positionCode: PositionCode.Conductor, contextGroupId: choirId, startDate }
    const existing = expectSuccess(await addDirectMembership(t.db, { userId: member, groupId: choirId, startDate }))
    const plan = expectSuccess(await fillPosition(t.db, { ...slot, userId: outsider }, TODAY))
    expect(await t.membershipsOf(outsider)).toMatchObject([{ groupId: choirId, startDate }])

    const replacement = expectSuccess(await fillPosition(t.db, { ...slot, userId: member, replaces: plan.id }, TODAY))
    expect(await listAppointmentsOfUser(t.db, outsider)).toEqual([])
    expect(await t.membershipsOf(outsider)).toEqual([])
    expectSuccess(await cancelPreparedAppointment(t.db, { appointmentId: replacement.id, today: TODAY }))
    expect(await t.membershipsOf(member)).toMatchObject([{ id: existing.id }])

    const plannedAgain = expectSuccess(await fillPosition(t.db, { ...slot, userId: outsider }, TODAY))
    expectSuccess(await cancelPreparedAppointment(t.db, { appointmentId: plannedAgain.id, today: TODAY }))
    expect(await t.membershipsOf(outsider)).toEqual([])

    const appointed = expectSuccess(await fillPosition(t.db, { ...slot, userId: outsider }, TODAY))
    expectSuccess(await endAppointment(t.db, { appointmentId: appointed.id, endDate: "2061-02-01" }))
    expect(await t.membershipsOf(outsider)).toMatchObject([{ groupId: choirId, startDate, endDate: null }])
  })

  test("a year too far ahead, or a finished one, is never set up", async () => {
    const input = { positionCode: PositionCode.Chair, userId: await t.user() }
    expect(await fillPosition(t.db, { ...input, organisationYear: 2062, startDate: "2062-07-01" }, TODAY)).toEqual(
      refusal("organisation-year-too-far-ahead")
    )
    expect(await fillPosition(t.db, { ...input, organisationYear: 2040, startDate: "2040-07-01" }, TODAY)).toEqual(
      refusal("period-conflict")
    )
    expect(await groupsOf(2062)).toEqual([])
    expect(await groupsOf(2040)).toEqual([])
  })

  test("finished years reject routine fills while History can still record appointments", async () => {
    const organisationYear = 2020
    const startDate = "2020-07-01"
    const contextGroupId = expectSuccess(
      await createOrganisationGroup(t.db, { type: GroupType.Board, organisationYear })
    ).id
    const userId = await t.user()
    const input = { contextGroupId, userId, positionCode: PositionCode.Chair, organisationYear, startDate }
    expect(await fillPosition(t.db, input, TODAY)).toEqual(refusal("period-conflict"))
    expectSuccess(await appointPosition(t.db, input))

    const groupId = expectSuccess(
      await createOrganisationGroup(t.db, { type: GroupType.TourCommittee, organisationYear })
    ).id
    const members = [{ userId: await t.user() }]
    for (const target of [{ groupId }, { groupType: GroupType.TourCommittee, organisationYear }]) {
      expect(await addGroupMembers(t.db, { target, members, startDate }, TODAY)).toEqual(refusal("period-conflict"))
    }
    expectSuccess(await addDirectMembership(t.db, { ...members[0], groupId, startDate }))
  })

  test("a holder filling in runs until the next planned one", async () => {
    const [substitute, successor] = [await t.user(), await t.user()]
    const input = { positionCode: PositionCode.Treasurer, organisationYear: 2060 }
    expectSuccess(await fillPosition(t.db, { ...input, userId: successor, startDate: "2061-02-01" }, TODAY))
    expectSuccess(await fillPosition(t.db, { ...input, userId: substitute, startDate: TODAY }, TODAY))
    expect(await listAppointmentsOfUser(t.db, substitute)).toMatchObject([{ startDate: TODAY, endDate: "2061-02-01" }])
  })

  test("a Choir representative sets up the year their committee belongs to", async () => {
    const userId = await t.user()
    const choirId = await t.groupId("MK")
    expectSuccess(await placeSinger(t.db, { userId, choirId, voice: "T1", startDate: "2055-08-20" }))
    expectSuccess(
      await fillPosition(
        t.db,
        {
          userId,
          positionCode: PositionCode.ChoirGigCoordinator,
          contextGroupId: choirId,
          organisationYear: 2060,
          startDate: TODAY
        },
        TODAY
      )
    )
    expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([{ organisationYear: 2060 }])
  })

  test("members are added together or not at all, and recruitment needs a Voice they sing", async () => {
    const [alto, bass] = [await t.singer("A2"), await t.singer("B1")]
    const target = { groupType: GroupType.RecruitmentCommittee, organisationYear: 2060 }
    const add = (members: { userId: string; voiceFamily?: "A" | "B" }[]) =>
      addGroupMembers(t.db, { target, members, startDate: TODAY }, TODAY)

    expect(await add([{ userId: alto, voiceFamily: "A" }, { userId: bass }])).toEqual(
      refusal("invalid-membership-voice")
    )
    expect(
      await add([
        { userId: alto, voiceFamily: "A" },
        { userId: bass, voiceFamily: "A" }
      ])
    ).toEqual(refusal("voice-not-sung-by-member"))
    expect(await t.membershipsOf(alto)).toEqual([])
    expectSuccess(
      await add([
        { userId: alto, voiceFamily: "A" },
        { userId: bass, voiceFamily: "B" }
      ])
    )
    expect(await t.membershipsOf(bass)).toMatchObject([{ voiceFamily: "B", voice: null, endDate: "2061-07-01" }])
  })

  test("a Voice family is refused anywhere else", async () => {
    expect(
      await addGroupMembers(
        t.db,
        {
          target: { groupType: GroupType.TourCommittee, organisationYear: 2060 },
          members: [{ userId: await t.singer("S1"), voiceFamily: "S" }],
          startDate: TODAY
        },
        TODAY
      )
    ).toEqual(refusal("invalid-membership-voice"))
  })

  test.each(["2060-11-20", "2061-01-10"])("a refill on %s changes the entire line-up or does nothing", async (date) => {
    const groupId = expectSuccess(
      await createOrganisationGroup(t.db, { name: uniqueName("Refill"), type: GroupType.GigGroup })
    ).id
    const [leaver, stayer, joiner] = [await t.singer("B1"), await t.singer("B1", "B2"), await t.singer("T1")]
    const leaving = expectSuccess(
      await addDirectMembership(t.db, { userId: leaver, groupId, voice: "B1", startDate: "2059-01-01" })
    )
    const staying = expectSuccess(
      await addDirectMembership(t.db, { userId: stayer, groupId, voice: "B1", startDate: "2059-01-01" })
    )
    expectSuccess(
      await fillPosition(
        t.db,
        { userId: leaver, positionCode: PositionCode.GigLeader, contextGroupId: groupId, startDate: "2059-02-01" },
        TODAY
      )
    )
    const refill = (voice: "T1" | "S1") =>
      refillGigGroup(
        t.db,
        {
          groupId,
          date,
          leave: [leaving.id],
          voices: [{ membershipId: staying.id, voice: "B2" }],
          join: [{ userId: joiner, voice }]
        },
        TODAY
      )
    expect(await refill("S1")).toEqual(refusal("voice-not-sung-by-member"))
    expect(await t.membershipsOf(leaver)).toMatchObject([{ endDate: null }])

    expectSuccess(await refill("T1"))
    expect(await t.membershipsOf(leaver)).toMatchObject([{ endDate: date }])
    expect(await listAppointmentsOfUser(t.db, leaver)).toMatchObject([{ endDate: date }])
    expect(await t.membershipsOf(stayer)).toMatchObject([{ voice: "B2", startDate: "2059-01-01" }])
    expect(await t.membershipsOf(joiner)).toMatchObject([{ voice: "T1", startDate: date }])
  })
})

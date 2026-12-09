import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { createOrganisationGroup } from "./appointments"
import {
  correctChoirPlacement,
  correctTenure,
  deleteAppointment,
  deleteChoirPlacement,
  deleteDirectMembership,
  recordChoirPlacement,
  recordMembership,
  recordTenure
} from "./member-history"
import { getMemberHistory } from "./read-models/member-history"
import { archiveGroup } from "./structure"
import { createOrgStructureTestDatabase, expectSuccess, uniqueName } from "./test-support"

const database = await createOrgStructureTestDatabase()
describe.skipIf(!database)("a member's history", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())
  beforeAll(async () => {
    expectSuccess(await createOrganisationGroup(t.db, { type: GroupType.ParentsMeeting }))
  })

  async function placedInKk() {
    const userId = await t.user()
    const placement = expectSuccess(
      await recordChoirPlacement(t.db, {
        userId,
        choirId: await t.groupId("KK"),
        startDate: "2006-08-28",
        endDate: "2014-07-01",
        voices: [
          { startDate: "2006-08-28", voice: "A2" },
          { startDate: "2009-01-15", voice: "A1" }
        ]
      })
    )
    return { userId, membershipId: placement.id }
  }

  test("a Choir placement records its Voices as Section Memberships, and reads back as one placement", async () => {
    const { userId, membershipId } = await placedInKk()
    const history = await getMemberHistory(t.db, userId)
    expect(history?.placements).toEqual([
      {
        membershipId,
        choirId: await t.groupId("KK"),
        startDate: "2006-08-28",
        endDate: "2014-07-01",
        voices: [
          { sectionId: await t.groupId("KKA"), voice: "A2", startDate: "2006-08-28", endDate: "2009-01-15" },
          { sectionId: await t.groupId("KKA"), voice: "A1", startDate: "2009-01-15", endDate: "2014-07-01" }
        ]
      }
    ])
    expect(history?.memberships).toEqual([])
  })

  test("correcting a placement rewrites its Voices and keeps its identity", async () => {
    const { userId, membershipId } = await placedInKk()
    expectSuccess(
      await correctChoirPlacement(t.db, {
        membershipId,
        choirId: await t.groupId("KK"),
        startDate: "2007-01-10",
        endDate: null,
        voices: [{ startDate: "2007-01-10", voice: "S1" }]
      })
    )
    expect((await getMemberHistory(t.db, userId))?.placements).toMatchObject([
      {
        membershipId,
        startDate: "2007-01-10",
        endDate: null,
        voices: [{ sectionId: await t.groupId("KKS"), voice: "S1", endDate: null }]
      }
    ])
  })

  test("a placement refuses a Voice its Choir doesn't sing, and Voices out of order", async () => {
    const userId = await t.user()
    const base = { userId, startDate: "2010-08-30", endDate: null }
    expect(
      await recordChoirPlacement(t.db, {
        ...base,
        choirId: await t.groupId("MK"),
        voices: [{ startDate: "2010-08-30", voice: "A1" }]
      })
    ).toEqual({ success: false, error: "voice-not-sung-in-choir" })
    expect(
      await recordChoirPlacement(t.db, {
        ...base,
        choirId: await t.groupId("MK"),
        voices: [{ startDate: "2010-09-30", voice: "T1" }]
      })
    ).toEqual({ success: false, error: "period-conflict" })
  })

  test("a Position that requires Membership is refused until the placement covering it is recorded", async () => {
    const userId = await t.user()
    const parent = {
      userId,
      positionCode: PositionCode.SectionParent,
      contextGroupId: await t.groupId("KKA"),
      startDate: "2008-08-25",
      endDate: "2010-07-01"
    } as const
    expect(await recordTenure(t.db, parent)).toEqual({ success: false, error: "not-a-member" })
    const placement = expectSuccess(
      await recordChoirPlacement(t.db, {
        userId,
        choirId: await t.groupId("KK"),
        startDate: "2006-08-28",
        endDate: "2014-07-01",
        voices: [{ startDate: "2006-08-28", voice: "A2" }]
      })
    )
    const tenure = expectSuccess(await recordTenure(t.db, parent))

    expect(await deleteChoirPlacement(t.db, { membershipId: placement.id })).toEqual({
      success: false,
      error: "membership-dependency"
    })
    expectSuccess(await deleteAppointment(t.db, { appointmentId: tenure.id }))
    expectSuccess(await deleteChoirPlacement(t.db, { membershipId: placement.id }))
    expect(await getMemberHistory(t.db, userId)).toMatchObject({ placements: [], appointments: [] })
  })

  test("a Board Position in a past year sets up that year, and a correction can move it to another year", async () => {
    const userId = await t.user()
    const secretary = expectSuccess(
      await recordTenure(t.db, {
        userId,
        positionCode: PositionCode.Secretary,
        organisationYear: 1995,
        startDate: "1995-07-01"
      })
    )
    expect((await getMemberHistory(t.db, userId))?.appointments).toMatchObject([
      {
        id: secretary.id,
        positionCode: PositionCode.Secretary,
        contextLabel: { type: GroupType.Board, organisationYear: 1995 },
        organisationYear: 1995,
        endDate: "1996-07-01"
      }
    ])
    expectSuccess(
      await correctTenure(t.db, {
        appointmentId: secretary.id,
        userId,
        positionCode: PositionCode.Secretary,
        organisationYear: 1996,
        startDate: "1996-07-01",
        endDate: "1997-07-01"
      })
    )
    expect((await getMemberHistory(t.db, userId))?.appointments).toMatchObject([
      { id: secretary.id, contextLabel: { type: GroupType.Board, organisationYear: 1996 }, organisationYear: 1996 }
    ])
  })

  test("a committee year is recorded by type and year, and a mistaken one can be deleted", async () => {
    const userId = await t.user()
    const membership = expectSuccess(
      await recordMembership(t.db, {
        userId,
        target: { groupType: GroupType.TourCommittee, organisationYear: 2010 },
        startDate: "2010-07-01"
      })
    )
    expect((await getMemberHistory(t.db, userId))?.memberships).toMatchObject([
      { id: membership.id, type: GroupType.TourCommittee, organisationYear: 2010, endDate: "2011-07-01" }
    ])
    expectSuccess(await deleteDirectMembership(t.db, { membershipId: membership.id }))
    expect((await getMemberHistory(t.db, userId))?.memberships).toEqual([])
  })

  test("an archived Group takes periods that are over, never an ongoing one", async () => {
    const userId = await t.singer("A2")
    const groupId = expectSuccess(
      await createOrganisationGroup(t.db, { name: uniqueName("Lucia"), type: GroupType.GigGroup })
    ).id
    expectSuccess(await archiveGroup(t.db, groupId))
    const sung = { userId, target: { groupId }, voice: "A2", startDate: "2007-11-01" } as const
    expect(await recordMembership(t.db, sung)).toEqual({ success: false, error: "group-archived" })
    expectSuccess(await recordMembership(t.db, { ...sung, endDate: "2013-01-01" }))
  })
})

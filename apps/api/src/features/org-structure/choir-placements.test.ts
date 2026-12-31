import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { appointPosition, correctAppointment, deleteAppointment } from "./appointments"
import { correctChoirPlacement, deleteChoirPlacement, recordChoirPlacement } from "./choir-placements"
import { getMemberHistory } from "./read-models/member-history"
import { createOrgStructureTestDatabase, expectSuccess, refusal } from "./test-support"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("a member's history", () => {
  const t = database as NonNullable<typeof database>
  beforeAll(async () => {
    // Stämföräldrar and the Sekreterare are in it.
    await t.ongoingGroup(GroupType.ParentsMeeting)
  })
  afterAll(() => t.drop())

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

  test("a placement refuses a Voice its Choir doesn't sing, and one that doesn't start with it", async () => {
    const placement = {
      userId: await t.user(),
      choirId: await t.groupId("MK"),
      startDate: "2010-08-30",
      endDate: null
    }
    expect(
      await recordChoirPlacement(t.db, { ...placement, voices: [{ startDate: "2010-08-30", voice: "A1" }] })
    ).toEqual(refusal("voice-not-sung-in-choir"))
    expect(
      await recordChoirPlacement(t.db, { ...placement, voices: [{ startDate: "2010-09-30", voice: "T1" }] })
    ).toEqual(refusal("period-conflict"))
  })

  test("a placement cannot be deleted while a Position depends on it", async () => {
    const { userId, membershipId } = await placedInKk()
    const tenure = expectSuccess(
      await appointPosition(t.db, {
        userId,
        positionCode: PositionCode.SectionParent,
        contextGroupId: await t.groupId("KKA"),
        startDate: "2008-08-25",
        endDate: "2010-07-01"
      })
    )
    expect(await deleteChoirPlacement(t.db, { membershipId })).toEqual(refusal("membership-dependency"))
    expectSuccess(await deleteAppointment(t.db, { appointmentId: tenure.id }))
    expectSuccess(await deleteChoirPlacement(t.db, { membershipId }))
    expect(await getMemberHistory(t.db, userId)).toMatchObject({ placements: [], appointments: [] })
  })

  test("a Board Position in a past year sets up that year, and a correction can move it to another year", async () => {
    const userId = await t.user()
    const position = { userId, positionCode: PositionCode.Secretary }
    const { id } = expectSuccess(
      await appointPosition(t.db, { ...position, organisationYear: 1995, startDate: "1995-07-01" })
    )
    expect((await getMemberHistory(t.db, userId))?.appointments).toMatchObject([
      { id, contextLabel: { type: GroupType.Board, organisationYear: 1995 }, endDate: "1996-07-01" }
    ])
    const corrected = { organisationYear: 1996, startDate: "1996-07-01", endDate: "1997-07-01" }
    expectSuccess(await correctAppointment(t.db, { ...position, ...corrected, appointmentId: id }))
    expect((await getMemberHistory(t.db, userId))?.appointments).toMatchObject([
      { id, contextLabel: { type: GroupType.Board, organisationYear: 1996 }, ...corrected }
    ])
  })
})

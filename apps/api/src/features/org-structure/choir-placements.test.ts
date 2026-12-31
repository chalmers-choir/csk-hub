import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { listVoiceCapabilities } from "@/features/voice"
import { appointPosition, deleteAppointment } from "./appointments"
import { correctChoirPlacement, deleteChoirPlacement, recordChoirPlacement } from "./choir-placements"
import { listDirectMembershipsOfUser } from "./read-models/user-records"
import { createOrgStructureTestDatabase, expectSuccess, refusal } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("Choir placements", () => {
  const t = database as NonNullable<typeof database>
  beforeAll(async () => {
    // Stämföräldrar are in it.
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

  test("a placement records its Voices as Section Memberships", async () => {
    const { userId, membershipId } = await placedInKk()
    const [choirId, altos] = [await t.groupId("KK"), await t.groupId("KKA")]
    const memberships = await listDirectMembershipsOfUser(t.db, userId)
    expect(memberships.filter(({ groupId }) => groupId === choirId)).toMatchObject([
      { id: membershipId, startDate: "2006-08-28", endDate: "2014-07-01" }
    ])
    expect(memberships.filter(({ groupId }) => groupId === altos)).toMatchObject([
      { voice: "A1", startDate: "2009-01-15", endDate: "2014-07-01" },
      { voice: "A2", startDate: "2006-08-28", endDate: "2009-01-15" }
    ])
  })

  test("only a placement that is not over says what someone can sing", async () => {
    const { userId, membershipId } = await placedInKk()
    expect(await listVoiceCapabilities(t.db, userId)).toEqual([])
    const stillThere = {
      membershipId,
      choirId: await t.groupId("KK"),
      startDate: "2006-08-28",
      endDate: null,
      voices: [
        { startDate: "2006-08-28", voice: "A2" as const },
        { startDate: "2009-01-15", voice: "A1" as const }
      ]
    }
    expectSuccess(await correctChoirPlacement(t.db, stillThere))
    expect(await listVoiceCapabilities(t.db, userId)).toEqual(["A1"])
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
    const memberships = await listDirectMembershipsOfUser(t.db, userId)
    expect(memberships.toSorted((a, b) => a.groupType.localeCompare(b.groupType))).toMatchObject([
      { id: membershipId, groupId: await t.groupId("KK"), startDate: "2007-01-10", endDate: null },
      { groupId: await t.groupId("KKS"), voice: "S1", startDate: "2007-01-10", endDate: null }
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
    expect(await listDirectMembershipsOfUser(t.db, userId)).toEqual([])
  })
})

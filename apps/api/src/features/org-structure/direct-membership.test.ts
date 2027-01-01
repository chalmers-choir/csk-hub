import { afterAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { appointPosition } from "./appointments"
import {
  addDirectMembership,
  changeGigVoice,
  correctDirectMembership,
  deleteDirectMembership,
  recordMembership,
  removeDirectMembership
} from "./direct-membership"
import { archiveGroup } from "./group-management"
import { listDirectMembershipsOfUser } from "./read-models/user-records"
import { placeSinger } from "./singers"
import { createOrgStructureTestDatabase, expectSuccess, refusal } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("Memberships", () => {
  const t = database as NonNullable<typeof database>
  const TODAY = "2060-11-25"
  afterAll(() => t.drop())

  describe("in a committee", () => {
    test("a Helper belongs to the year they joined, and an Other Group has no end", async () => {
      const userId = await t.user()
      const committee = await t.annualGroup(GroupType.SocialCommittee, 2026)
      const other = await t.ongoingGroup(GroupType.Other)
      for (const groupId of [committee, other])
        expectSuccess(await addDirectMembership(t.db, { userId, groupId, startDate: "2026-09-01" }))
      expect(await t.membershipsIn(committee)).toMatchObject([{ endDate: "2027-07-01" }])
      expect(await t.membershipsIn(other)).toMatchObject([{ endDate: null }])
    })

    test("the Board and Föräldramötet are only entered through a Position", async () => {
      const groups = [await t.annualGroup(GroupType.Board, 2027), await t.ongoingGroup(GroupType.ParentsMeeting)]
      for (const groupId of groups)
        expect(await addDirectMembership(t.db, { userId: await t.user(), groupId, startDate: "2027-09-01" })).toEqual(
          refusal("direct-membership-forbidden")
        )
    })

    test("nobody is a Helper while their Position grants the committee", async () => {
      const groupId = await t.annualGroup(GroupType.SocialCommittee, 2028)
      const userId = await t.user()
      const helped = { startDate: "2028-07-01", endDate: "2028-09-01" }
      const { id: membershipId } = expectSuccess(await addDirectMembership(t.db, { userId, groupId, ...helped }))
      expectSuccess(
        await appointPosition(t.db, {
          userId,
          positionCode: PositionCode.SocialCoordinator,
          contextGroupId: await t.annualGroup(GroupType.Board, 2028),
          startDate: "2028-09-01",
          endDate: "2028-12-01"
        })
      )

      expect(await addDirectMembership(t.db, { userId, groupId, startDate: "2028-10-01" })).toEqual(
        refusal("already-holding-position")
      )
      expect(await correctDirectMembership(t.db, { membershipId, groupId, ...helped, endDate: "2028-10-01" })).toEqual(
        refusal("already-holding-position")
      )
      expect(await t.membershipsOf(userId)).toMatchObject([helped])
      expectSuccess(await addDirectMembership(t.db, { userId, groupId, startDate: "2028-12-01" }))
    })
  })

  describe("in a gig group", () => {
    test("everyone sings a Voice they can sing, whatever they sing in their Choir", async () => {
      const groupId = await t.ongoingGroup(GroupType.GigGroup)
      const userId = await t.singer("B1")
      const choirId = await t.groupId("KK")
      expectSuccess(await placeSinger(t.db, { userId, choirId, voice: "B2", startDate: "2026-09-01" }))
      const joining = { userId, groupId, startDate: "2026-09-01" }
      expect(await addDirectMembership(t.db, joining)).toEqual(refusal("invalid-membership-voice"))
      expect(await addDirectMembership(t.db, { ...joining, voice: "T1" })).toEqual(refusal("voice-not-sung-by-member"))
      expectSuccess(await addDirectMembership(t.db, { ...joining, voice: "B1" }))
    })

    test("changing Voice keeps the Membership and its dates", async () => {
      const groupId = await t.ongoingGroup(GroupType.GigGroup)
      const userId = await t.singer("B1", "B2")
      const period = { startDate: "2026-09-01", endDate: "2027-01-01" }
      const { id } = expectSuccess(await addDirectMembership(t.db, { userId, groupId, voice: "B1", ...period }))
      expect(await changeGigVoice(t.db, { membershipId: id, voice: "S1" })).toEqual(refusal("voice-not-sung-by-member"))
      expectSuccess(await changeGigVoice(t.db, { membershipId: id, voice: "B2" }))
      expect(await t.membershipsIn(groupId)).toMatchObject([{ id, voice: "B2", ...period }])
    })
  })

  test("a Choir and its Sections take placements instead", async () => {
    const userId = await t.user()
    for (const groupId of [await t.groupId("KK"), await t.groupId("KKB")])
      expect(await addDirectMembership(t.db, { userId, groupId, voice: "B1", startDate: "2025-09-01" })).toEqual(
        refusal("section-requires-placement")
      )
  })

  test("a correction must fit the Group's year, and a refused one changes nothing", async () => {
    const groupId = await t.annualGroup(GroupType.Archives, 2029)
    const userId = await t.user()
    const { id } = expectSuccess(await addDirectMembership(t.db, { userId, groupId, startDate: "2029-09-01" }))
    const corrected = { groupId, startDate: "2029-08-01", endDate: "2030-06-01" }
    expectSuccess(await correctDirectMembership(t.db, { membershipId: id, ...corrected }))
    expect(await correctDirectMembership(t.db, { membershipId: id, ...corrected, endDate: null })).toEqual(
      refusal("period-conflict")
    )
    expect(await t.membershipsOf(userId)).toMatchObject([{ id, ...corrected }])
  })

  test("someone added today is taken away without a trace, others from a date", async () => {
    const groupId = await t.ongoingGroup(GroupType.Other)
    const [addedToday, addedBefore] = [await t.user(), await t.user()]
    for (const [userId, startDate] of [
      [addedToday, TODAY],
      [addedBefore, "2060-01-01"]
    ] as const) {
      const { id } = expectSuccess(await addDirectMembership(t.db, { userId, groupId, startDate }))
      expectSuccess(await removeDirectMembership(t.db, { membershipId: id, date: "2060-11-26" }, TODAY))
    }
    expect(await t.membershipsIn(groupId)).toMatchObject([{ userId: addedBefore, endDate: "2060-11-26" }])
  })

  test("a past committee is recorded by type and year, and a mistaken record can be deleted", async () => {
    const userId = await t.user()
    const target = { groupType: GroupType.TourCommittee, organisationYear: 2010 }
    const { id } = expectSuccess(await recordMembership(t.db, { userId, target, startDate: "2010-07-01" }))
    expect(await listDirectMembershipsOfUser(t.db, userId)).toMatchObject([
      { id, groupType: GroupType.TourCommittee, startDate: "2010-07-01", endDate: "2011-07-01" }
    ])
    expectSuccess(await deleteDirectMembership(t.db, { membershipId: id }))
    expect(await listDirectMembershipsOfUser(t.db, userId)).toEqual([])
  })

  test("an archived Group takes periods that are over, never an ongoing one", async () => {
    const userId = await t.singer("A2")
    const groupId = await t.ongoingGroup(GroupType.GigGroup)
    expectSuccess(await archiveGroup(t.db, groupId))
    const sung = { userId, groupId, voice: "A2", startDate: "2007-11-01" } as const
    expect(await addDirectMembership(t.db, sung)).toEqual(refusal("group-archived"))
    expectSuccess(await addDirectMembership(t.db, { ...sung, endDate: "2013-01-01" }))
  })
})

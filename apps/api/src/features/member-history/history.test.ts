import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { appointPosition, correctAppointment, recordChoirPlacement } from "@/features/org-structure"
import { createOrgStructureTestDatabase, expectSuccess } from "@test/org-structure"
import { getMemberHistory } from "./history"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("a member's history", () => {
  const t = database as NonNullable<typeof database>
  beforeAll(async () => {
    // The Sekreterare is in it.
    await t.ongoingGroup(GroupType.ParentsMeeting)
  })
  afterAll(() => t.drop())

  test("a Choir Membership and its Section Memberships read as one placement", async () => {
    const userId = await t.user()
    const choirId = await t.groupId("KK")
    const placement = expectSuccess(
      await recordChoirPlacement(t.db, {
        userId,
        choirId,
        startDate: "2006-08-28",
        endDate: "2014-07-01",
        voices: [
          { startDate: "2006-08-28", voice: "A2" },
          { startDate: "2009-01-15", voice: "A1" }
        ]
      })
    )
    const history = await getMemberHistory(t.db, userId)
    expect(history?.placements).toEqual([
      {
        membershipId: placement.id,
        choirId,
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

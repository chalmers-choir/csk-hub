import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { eq } from "drizzle-orm"
import { listVoiceCapabilities } from "@/features/voice"
import { positionAppointment } from "@/core/db/schema/org-structure"
import { insertMemberships } from "@test/memberships"
import { appointPosition, correctAppointment } from "./appointments"
import { correctChoirPlacement, recordChoirPlacement } from "./choir-placements"
import { listAppointmentsOfUser } from "./read-models/user-records"
import { changeVoice, leaveChoir, placeSinger } from "./singers"
import { createOrgStructureTestDatabase, expectSuccess, refusal } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("a singer in a Choir", () => {
  const t = database as NonNullable<typeof database>
  const TODAY = "2060-11-25"
  beforeAll(async () => {
    // Stämföräldrar are in it.
    await t.ongoingGroup(GroupType.ParentsMeeting)
  })
  afterAll(() => t.drop())

  async function singerIn(choir: string, voice: VoiceDivision, startDate = "2055-08-20") {
    const userId = await t.user()
    const choirId = await t.groupId(choir)
    expectSuccess(await placeSinger(t.db, { userId, choirId, voice, startDate }))
    return { userId, choirId }
  }

  async function sectionParentIn(choir: string, voice: VoiceDivision, section: string) {
    const singer = await singerIn(choir, voice)
    expectSuccess(
      await appointPosition(t.db, {
        userId: singer.userId,
        positionCode: PositionCode.SectionParent,
        contextGroupId: await t.groupId(section),
        startDate: "2056-01-01"
      })
    )
    return singer
  }

  test("a Voice places the singer in the Section that sings it, and in the Choir", async () => {
    const { userId, choirId } = await singerIn("KK", "B2")
    const memberships = await t.membershipsOf(userId)
    expect(memberships).toHaveLength(2)
    expect(memberships).toContainEqual(expect.objectContaining({ groupId: choirId, voice: null }))
    expect(memberships).toContainEqual(expect.objectContaining({ groupId: await t.groupId("KKB"), voice: "B2" }))
    expect(await placeSinger(t.db, { userId, choirId: await t.groupId("MK"), voice: "S1", startDate: TODAY })).toEqual(
      refusal("voice-not-sung-in-choir")
    )
  })

  test("nobody is placed twice, and a Choir already joined takes a Voice only while the singer has none", async () => {
    const { userId, choirId } = await singerIn("KK", "B1", "2030-01-01")
    const again = { userId, choirId, startDate: "2031-01-01" }
    expect(await placeSinger(t.db, { ...again, voice: "B2" })).toEqual(refusal("already-member"))
    expect(await placeSinger(t.db, { ...again, voice: "T1" })).toEqual(refusal("already-in-section"))

    const unplaced = await t.user()
    const placement = { userId: unplaced, choirId, startDate: "2030-01-01", endDate: null, voices: [] }
    expectSuccess(await recordChoirPlacement(t.db, placement))
    const placed = { userId: unplaced, choirId, voice: "T1" } as const
    expect(await placeSinger(t.db, { ...placed, startDate: "2029-01-01" })).toEqual(refusal("not-a-choir-member"))
    expectSuccess(await placeSinger(t.db, { ...placed, startDate: "2030-06-01" }))
    expect(await t.membershipsOf(unplaced)).toMatchObject([
      { groupId: choirId, startDate: "2030-01-01", endDate: null },
      { groupId: await t.groupId("KKT"), voice: "T1", startDate: "2030-06-01", endDate: null }
    ])
  })

  test("a new Voice counts from its date, and the earlier one is kept", async () => {
    const { userId, choirId } = await singerIn("DK", "S1", "2024-08-01")
    const change = { userId, choirId, voice: "S2", date: "2025-01-01" } as const
    expect(await changeVoice(t.db, { ...change, date: "2024-07-31" })).toEqual(refusal("not-a-singer"))
    expectSuccess(await changeVoice(t.db, change))
    expect((await t.membershipsOf(userId)).filter(({ voice }) => voice)).toMatchObject([
      { groupId: await t.groupId("DKS1"), voice: "S1", endDate: "2025-01-01" },
      { groupId: await t.groupId("DKS2"), voice: "S2", startDate: "2025-01-01", endDate: null }
    ])
  })

  test("being placed ticks the Voice among what they can sing, and a new one is added to it", async () => {
    const { userId, choirId } = await singerIn("KK", "B2")
    expect(await listVoiceCapabilities(t.db, userId)).toEqual(["B2"])
    expectSuccess(await changeVoice(t.db, { userId, choirId, voice: "B1", date: TODAY }, TODAY))
    expect(await listVoiceCapabilities(t.db, userId)).toEqual(["B1", "B2"])
  })

  test("a change on the day a placement starts corrects it, unless that day has passed", async () => {
    const { userId, choirId } = await singerIn("MK", "T1", TODAY)
    const change = { userId, choirId, date: TODAY }
    expectSuccess(await changeVoice(t.db, { ...change, voice: "T2" }, TODAY))
    expect((await t.membershipsOf(userId)).filter(({ voice }) => voice)).toMatchObject([
      { voice: "T2", startDate: TODAY, endDate: null }
    ])
    expect(await changeVoice(t.db, { ...change, voice: "T1" }, "2060-11-26")).toEqual(refusal("period-conflict"))
  })

  test("a Stämförälder may change Voice within the Section, but leaving it must end the Position", async () => {
    const { userId, choirId } = await sectionParentIn("KK", "T1", "KKT")
    expectSuccess(await changeVoice(t.db, { userId, choirId, voice: "T2", date: "2057-01-01" }, TODAY))
    expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([{ endDate: null }])

    const move = { userId, choirId, voice: "B1", date: TODAY } as const
    expect(await changeVoice(t.db, move, TODAY)).toEqual(refusal("membership-dependency"))
    expectSuccess(await changeVoice(t.db, { ...move, endAppointments: true }, TODAY))
    expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([{ endDate: TODAY }])
  })

  test("leaving ends the Choir and Section together, once Positions there may end", async () => {
    const { userId, choirId } = await sectionParentIn("MK", "B2", "MKB2")
    const leaving = { userId, choirId, endDate: "2060-12-01" }
    const before = await t.membershipsOf(userId)
    expect(await leaveChoir(t.db, leaving, TODAY)).toEqual(refusal("membership-dependency"))
    expect(await t.membershipsOf(userId)).toEqual(before)

    const planned = { userId, choirId, voice: "B1", date: "2061-01-10", endAppointments: true } as const
    expectSuccess(await changeVoice(t.db, planned, TODAY))
    expectSuccess(await leaveChoir(t.db, { ...leaving, endAppointments: true }, TODAY))
    expect((await t.membershipsOf(userId)).map(({ endDate }) => endDate)).toEqual(["2060-12-01", "2060-12-01"])
    expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([{ endDate: "2060-12-01" }])
  })

  test("leaving is refused while another Voice is planned after it, unless that may go", async () => {
    const { userId, choirId } = await singerIn("KK", "B1")
    expectSuccess(await changeVoice(t.db, { userId, choirId, voice: "B2", date: "2061-01-10" }, TODAY))
    const leaving = { userId, choirId, endDate: "2060-12-01" }
    const before = await t.membershipsOf(userId)
    expect(await leaveChoir(t.db, leaving, TODAY)).toEqual(refusal("not-a-choir-member"))
    expect(await t.membershipsOf(userId)).toEqual(before)
    expectSuccess(await leaveChoir(t.db, { ...leaving, endAppointments: true }, TODAY))
    expect((await t.membershipsOf(userId)).map(({ endDate }) => endDate)).toEqual(["2060-12-01", "2060-12-01"])
  })

  test("a Dirigent leaves the Choir like anyone else, which ends the tenure once that is named", async () => {
    const [userId, choirId] = [await t.user(), await t.groupId("DK")]
    const position = { userId, positionCode: PositionCode.Conductor, contextGroupId: choirId }
    expectSuccess(await appointPosition(t.db, { ...position, startDate: "2058-01-01" }))
    const leaving = { userId, choirId, endDate: TODAY }
    expect(await leaveChoir(t.db, leaving, TODAY)).toEqual(refusal("membership-dependency"))
    expectSuccess(await leaveChoir(t.db, { ...leaving, endAppointments: true }, TODAY))
    expect(await t.membershipsOf(userId)).toMatchObject([{ groupId: choirId, endDate: TODAY }])
    expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([{ endDate: TODAY }])
  })

  describe("a Dirigent sings in no Choir", () => {
    const refused = refusal("dirigent-without-voice")
    const [before, start, end] = ["2062-01-01", "2063-01-01", "2064-01-01"]

    async function dirigent(choir: string, elsewhere: string) {
      const [userId, leads] = [await t.user(), await t.groupId(choir)]
      const position = { userId, positionCode: PositionCode.Conductor, contextGroupId: leads }
      const { id } = expectSuccess(await appointPosition(t.db, { ...position, startDate: start, endDate: end }))
      return { userId, leads, other: await t.groupId(elsewhere), position, appointmentId: id }
    }

    test("so no Voice is given during the tenure, in any of them", async () => {
      const { userId, leads, other } = await dirigent("KK", "MK")
      for (const choirId of [leads, other])
        expect(await placeSinger(t.db, { userId, choirId, voice: "B1", startDate: start })).toEqual(refused)
      const placement = { userId, choirId: other, startDate: before, endDate: null }
      const sung = { ...placement, voices: [{ startDate: before, voice: "B1" as const }] }
      expect(await recordChoirPlacement(t.db, sung)).toEqual(refused)

      const { id: membershipId } = expectSuccess(await recordChoirPlacement(t.db, { ...sung, endDate: start }))
      expect(await correctChoirPlacement(t.db, { ...sung, membershipId })).toEqual(refused)
      expectSuccess(await correctChoirPlacement(t.db, { ...placement, membershipId, voices: [] }))
      expectSuccess(await placeSinger(t.db, { userId, choirId: leads, voice: "B1", startDate: end }))
    })

    test("so a tenure may only meet a Voice, which it never ends", async () => {
      const { userId, choirId } = await singerIn("MK", "B1", before)
      const leads = await t.groupId("DK")
      const position = { userId, positionCode: PositionCode.Conductor, contextGroupId: leads }
      const memberships = await t.membershipsOf(userId)
      expect(await appointPosition(t.db, { ...position, startDate: start })).toEqual(refused)
      expect(await t.membershipsOf(userId)).toEqual(memberships)

      expectSuccess(await leaveChoir(t.db, { userId, choirId, endDate: start }))
      const { id: appointmentId } = expectSuccess(await appointPosition(t.db, { ...position, startDate: start }))
      const placement = (await t.membershipsOf(userId)).find(({ groupId }) => groupId === leads)
      const longer = { choirId: leads, startDate: before, endDate: null, voices: [] }
      expectSuccess(await correctChoirPlacement(t.db, { membershipId: placement?.id as string, ...longer }))
      expect(await correctAppointment(t.db, { appointmentId, ...position, startDate: "2062-12-31" })).toEqual(refused)
    })

    test("though an overlap already stored blocks nothing outside it", async () => {
      const { userId, other, position, appointmentId } = await dirigent("MK", "KK")
      const groupId = await t.groupId("KKB")
      await t.db.delete(positionAppointment).where(eq(positionAppointment.id, appointmentId))
      await insertMemberships(t.db, { userId, groupId, voice: "B1", startDate: before })
      await t.db.insert(positionAppointment).values({ id: appointmentId, ...position, startDate: start, endDate: end })

      expect(await changeVoice(t.db, { userId, choirId: other, voice: "B2", date: "2063-06-01" })).toEqual(refused)
      expectSuccess(await changeVoice(t.db, { userId, choirId: other, voice: "B2", date: end }))
      const tenure = { appointmentId, ...position, startDate: start, endDate: end }
      expect(await correctAppointment(t.db, tenure)).toEqual(refused)
      expectSuccess(await leaveChoir(t.db, { userId, choirId: other, endDate: start, endAppointments: true }, before))
      expectSuccess(await correctAppointment(t.db, tenure))
    })
  })

  test("leaving keeps earlier periods in the Choir as they were", async () => {
    const { userId, choirId } = await singerIn("DK", "A1", "2020-01-01")
    expectSuccess(await leaveChoir(t.db, { userId, choirId, endDate: "2022-01-01" }))
    expectSuccess(await placeSinger(t.db, { userId, choirId, voice: "A1", startDate: "2024-01-01" }))
    expectSuccess(await leaveChoir(t.db, { userId, choirId, endDate: "2025-01-01" }))
    const inChoir = (await t.membershipsOf(userId)).filter(({ groupId }) => groupId === choirId)
    expect(inChoir).toMatchObject([
      { startDate: "2020-01-01", endDate: "2022-01-01" },
      { startDate: "2024-01-01", endDate: "2025-01-01" }
    ])
  })

  test("only a Choir can be left this way", async () => {
    const groupId = await t.ongoingGroup(GroupType.Other)
    expect(await leaveChoir(t.db, { userId: await t.user(), choirId: groupId, endDate: TODAY })).toEqual(
      refusal("group-not-found")
    )
  })
})

import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import {
  createOrgStructureTestDatabase,
  expectSuccess,
  type OrgStructureTestDatabase,
  uniqueName
} from "@test/org-structure"
import { eq, sql } from "drizzle-orm"
import { associationMembership } from "@/core/db/schema/association-membership"
import { user } from "@/core/db/schema/auth"
import { directMembership, positionAppointment } from "@/core/db/schema/org-structure"
import { appointPosition, correctAppointment } from "./appointments"
import { createOrganisationGroup } from "./group-management"
import { listCommittees } from "./read-models/roster/committees"
import { listPositionSlots } from "./read-models/roster/positions"
import { addDirectMembership, correctDirectMembership } from "./direct-membership"
import { changeVoice, placeSinger } from "./singers"
import { correctChoirPlacement, deleteChoirPlacement, recordChoirPlacement } from "./choir-placements"
import { departFromGroups, endParticipation, planDeparture } from "./departure"

const database = await createOrgStructureTestDatabase()
describe.skipIf(!database)("departure from CSK", () => {
  let t: OrgStructureTestDatabase

  beforeAll(async () => {
    t = database as OrgStructureTestDatabase
    await t.ongoingGroup(GroupType.ParentsMeeting)
  })
  afterAll(async () => {
    await t.drop()
  })

  async function periodsOf(userId: string) {
    const [memberships, appointments] = await Promise.all([
      t.membershipsOf(userId),
      t.db.select().from(positionAppointment).where(eq(positionAppointment.userId, userId))
    ])
    return { memberships, appointments }
  }

  /** A singer in KKB since `year` and its Stämförälder, with a gig group that ended and one that is planned. */
  async function longServingSinger(year: number) {
    const userId = await t.singer("B1")
    const section = await t.groupId("KKB")
    const choir = await t.groupId("KK")
    expectSuccess(await placeSinger(t.db, { userId, choirId: choir, voice: "B1", startDate: `${year}-01-10` }))
    const parent = expectSuccess(
      await appointPosition(t.db, {
        userId,
        positionCode: PositionCode.SectionParent,
        contextGroupId: section,
        startDate: `${year}-02-01`,
        endDate: `${year + 1}-01-01`
      })
    )
    const finished = expectSuccess(
      await createOrganisationGroup(t.db, { name: uniqueName("Finished gigs"), type: GroupType.GigGroup })
    )
    const planned = expectSuccess(
      await createOrganisationGroup(t.db, { name: uniqueName("Planned gigs"), type: GroupType.GigGroup })
    )
    const ended = expectSuccess(
      await addDirectMembership(t.db, {
        userId,
        groupId: finished.id,
        startDate: `${year}-01-15`,
        endDate: `${year}-02-15`,
        voice: "B1"
      })
    )
    const future = expectSuccess(
      await addDirectMembership(t.db, { userId, groupId: planned.id, startDate: `${year}-06-01`, voice: "B1" })
    )
    return { userId, section, choir, parent, ended, future }
  }

  test("lists what ends, what is cancelled and nothing already over", async () => {
    const { userId, section, choir, parent, ended, future } = await longServingSinger(2070)

    const plan = await planDeparture(t.db, { userId, today: "2070-03-01" })

    expect(plan.memberships).toHaveLength(3)
    expect(plan.memberships.map(({ group, outcome }) => [group.id, outcome])).toEqual(
      expect.arrayContaining([
        [choir, "end"],
        [section, "end"]
      ])
    )
    expect(plan.memberships.some(({ id }) => id === ended.id)).toBe(false)
    expect(plan.memberships.find(({ id }) => id === future.id)).toMatchObject({
      outcome: "cancel",
      group: { type: GroupType.GigGroup }
    })
    expect(plan.appointments).toEqual([
      expect.objectContaining({
        id: parent.id,
        positionCode: PositionCode.SectionParent,
        outcome: "end",
        context: expect.objectContaining({ id: section, type: GroupType.Section, choirName: "KK", sectionVoice: "B" })
      })
    ])
  })

  test("ends current participation on the day, cancels what has not begun and keeps the history", async () => {
    const { userId, section, choir, parent, ended, future } = await longServingSinger(2075)

    expectSuccess(await departFromGroups(t.db, { userId, today: "2075-03-01" }))

    const { memberships, appointments } = await periodsOf(userId)
    const endOf = (groupId: string) => memberships.find((row) => row.groupId === groupId)?.endDate
    expect(endOf(choir)).toBe("2075-03-01")
    expect(endOf(section)).toBe("2075-03-01")
    expect(memberships.find(({ id }) => id === ended.id)?.endDate).toBe("2075-02-15")
    expect(memberships.some(({ id }) => id === future.id)).toBe(false)
    expect(appointments).toEqual([expect.objectContaining({ id: parent.id, endDate: "2075-03-01" })])
  })

  test("removes participation that begins on the day of departure rather than leaving a record of no days", async () => {
    const userId = await t.user()
    const choir = await t.groupId("MK")
    expectSuccess(await placeSinger(t.db, { userId, choirId: choir, voice: "T1", startDate: "2071-05-01" }))

    expect((await planDeparture(t.db, { userId, today: "2071-05-01" })).memberships).toEqual([
      expect.objectContaining({ outcome: "cancel" }),
      expect.objectContaining({ outcome: "cancel" })
    ])
    expectSuccess(await departFromGroups(t.db, { userId, today: "2071-05-01" }))
    expect((await periodsOf(userId)).memberships).toEqual([])
  })

  test("a planned change of Voice is cancelled, and the one sung now ends with the placement", async () => {
    const userId = await t.user()
    const choirId = await t.groupId("KK")
    expectSuccess(await placeSinger(t.db, { userId, choirId, voice: "B1", startDate: "2078-01-01" }))
    expectSuccess(await changeVoice(t.db, { userId, choirId, voice: "T1", date: "2078-09-01" }, "2078-01-01"))

    const plan = expectSuccess(await departFromGroups(t.db, { userId, today: "2078-06-01" }))

    expect(plan.memberships.map(({ outcome }) => outcome)).toEqual(["end", "end", "cancel"])
    const period = { startDate: "2078-01-01", endDate: "2078-06-01" }
    expect((await periodsOf(userId)).memberships).toMatchObject([period, period])
  })

  test("a planned Dirigent who leaves CSK never joins the Choir", async () => {
    const userId = await t.user()
    const choir = await t.groupId("DK")
    expectSuccess(
      await appointPosition(t.db, {
        userId,
        positionCode: PositionCode.Conductor,
        contextGroupId: choir,
        startDate: "2072-08-01"
      })
    )

    expectSuccess(await departFromGroups(t.db, { userId, today: "2072-07-01" }))

    expect(await periodsOf(userId)).toEqual({ memberships: [], appointments: [] })
  })

  describe("a Former member", () => {
    async function former() {
      const userId = await t.singer("T1")
      await t.db.insert(associationMembership).values({ userId, status: "former", startDate: "2020-01-01" })
      return userId
    }

    test("receives no new placement, Membership or appointment", async () => {
      const userId = await former()
      const committee = expectSuccess(
        await createOrganisationGroup(t.db, { name: uniqueName("Committee"), type: GroupType.Other })
      )

      expect(
        await placeSinger(t.db, { userId, choirId: await t.groupId("MK"), voice: "T1", startDate: "2073-01-01" })
      ).toEqual({ success: false, error: "former-member" })
      expect(await addDirectMembership(t.db, { userId, groupId: committee.id, startDate: "2073-01-01" })).toEqual({
        success: false,
        error: "former-member"
      })
      expect(
        await appointPosition(t.db, {
          userId,
          positionCode: PositionCode.Conductor,
          contextGroupId: await t.groupId("KK"),
          startDate: "2073-01-01"
        })
      ).toEqual({ success: false, error: "former-member" })
    })

    test("keeps a correctable history, but no correction reopens it past today", async () => {
      const userId = await t.singer("B1")
      const section = await t.groupId("KKB")
      const board = { id: await t.annualGroup(GroupType.Board, 2020) }
      const choirId = await t.groupId("KK")
      expectSuccess(await placeSinger(t.db, { userId, choirId, voice: "B1", startDate: "2020-01-01" }))
      const parent = expectSuccess(
        await appointPosition(t.db, {
          userId,
          positionCode: PositionCode.SectionParent,
          contextGroupId: section,
          startDate: "2020-02-01",
          endDate: "2022-01-01"
        })
      )
      const chair = expectSuccess(
        await appointPosition(t.db, {
          userId,
          positionCode: PositionCode.Chair,
          contextGroupId: board.id,
          organisationYear: 2020,
          startDate: "2020-07-01"
        })
      )
      expectSuccess(await departFromGroups(t.db, { userId, today: "2021-01-01" }))
      await t.db.insert(associationMembership).values({ userId, status: "former", startDate: "2020-01-01" })
      const [placement] = (await periodsOf(userId)).memberships.filter((row) => row.groupId === choirId)
      const today = "2021-06-01"
      const correctPlacement = (endDate: string | null) =>
        correctChoirPlacement(
          t.db,
          {
            membershipId: placement.id,
            choirId,
            startDate: "2020-01-05",
            endDate,
            voices: [{ startDate: "2020-01-05", voice: "B1" }]
          },
          today
        )
      const correctParent = (endDate: string | null) =>
        correctAppointment(
          t.db,
          {
            appointmentId: parent.id,
            userId,
            positionCode: PositionCode.SectionParent,
            contextGroupId: section,
            startDate: "2020-02-01",
            endDate
          },
          today
        )
      const correctChair = (endDate: string) =>
        correctAppointment(
          t.db,
          {
            appointmentId: chair.id,
            userId,
            positionCode: PositionCode.Chair,
            contextGroupId: board.id,
            organisationYear: 2020,
            startDate: "2020-08-01",
            endDate
          },
          today
        )

      for (const reopening of [correctPlacement(null), correctParent(null), correctChair("2021-07-01")])
        expect(await reopening).toEqual({ success: false, error: "former-member" })
      expectSuccess(await correctParent("2020-12-01"))
      expectSuccess(await correctChair("2021-01-01"))
      expectSuccess(await correctPlacement("2021-01-01"))
    })

    test("takes past Memberships and appointments, but none that reaches past today", async () => {
      const userId = await former()
      const today = "2021-06-01"
      const other = expectSuccess(
        await createOrganisationGroup(t.db, { name: uniqueName("Other"), type: GroupType.Other })
      )
      const choirId = await t.groupId("MK")
      const join = (endDate?: string) =>
        addDirectMembership(t.db, { userId, groupId: other.id, startDate: "2019-01-01", endDate }, today)
      const conduct = (endDate?: string) =>
        appointPosition(
          t.db,
          {
            userId,
            positionCode: PositionCode.Conductor,
            contextGroupId: choirId,
            startDate: "2019-01-01",
            endDate
          },
          today
        )

      for (const command of [join, conduct]) {
        expect(await command()).toEqual({ success: false, error: "former-member" })
        expect(await command("2021-06-02")).toEqual({ success: false, error: "former-member" })
        expectSuccess(await command("2021-06-01"))
      }
    })

    test("takes past Choir placements in their history, but none that reaches past today", async () => {
      const userId = await t.singer("B1")
      const choirId = await t.groupId("KK")
      const voices = [{ startDate: "2020-01-01", voice: "B1" as const }]
      const placement = { choirId, startDate: "2020-01-01", voices }
      const today = "2021-06-01"
      await t.db.insert(associationMembership).values({ userId, status: "former", startDate: "2020-01-01" })
      const record = (endDate: string | null) => recordChoirPlacement(t.db, { userId, ...placement, endDate }, today)
      expect(await record(null)).toEqual({ success: false, error: "former-member" })
      expect(await record("2021-07-01")).toEqual({ success: false, error: "former-member" })
      const { id: membershipId } = expectSuccess(await record("2021-01-01"))
      const correct = (endDate: string | null) =>
        correctChoirPlacement(t.db, { membershipId, ...placement, endDate }, today)

      expect(await correct(null)).toEqual({ success: false, error: "former-member" })
      expect(await correct("2021-07-01")).toEqual({ success: false, error: "former-member" })
      expectSuccess(await correct("2020-12-01"))
    })

    test("cannot be moved into a new period, though the existing record stays as it is", async () => {
      const userId = await t.singer("T1")
      const choir = await t.groupId("MK")
      expectSuccess(await placeSinger(t.db, { userId, choirId: choir, voice: "T1", startDate: "2074-01-01" }))
      await t.db.insert(associationMembership).values({ userId, status: "former", startDate: "2020-01-01" })

      expect(
        await changeVoice(t.db, { userId, choirId: choir, voice: "T2", date: "2074-02-01" }, "2074-03-01")
      ).toEqual({ success: false, error: "former-member" })
    })
  })

  describe("once the person is erased", () => {
    async function erase(userId: string, today: string) {
      await t.db.transaction(async (tx) => {
        await endParticipation(tx, { userId, today })
        await tx.delete(user).where(eq(user.id, userId))
      })
    }

    test("keeps past periods without the person, and frees the Position", async () => {
      const { userId, section, parent, ended, future } = await longServingSinger(2080)

      await erase(userId, "2080-03-01")

      const find = async (id: string) =>
        (await t.db.select().from(directMembership).where(eq(directMembership.id, id))).at(0)
      expect(await find(ended.id)).toMatchObject({ userId: null, startDate: "2080-01-15", endDate: "2080-02-15" })
      expect(await find(future.id)).toBeUndefined()
      const [tenure] = await t.db.select().from(positionAppointment).where(eq(positionAppointment.id, parent.id))
      expect(tenure).toMatchObject({ userId: null, startDate: "2080-02-01", endDate: "2080-03-01" })

      const successor = await t.singer("B1")
      expectSuccess(
        await placeSinger(t.db, {
          userId: successor,
          choirId: await t.groupId("KK"),
          voice: "B1",
          startDate: "2080-01-10"
        })
      )
      expectSuccess(
        await appointPosition(t.db, {
          userId: successor,
          positionCode: PositionCode.SectionParent,
          contextGroupId: section,
          startDate: "2080-03-01",
          endDate: "2081-01-01"
        })
      )
      const userIds = (await t.membersOn(section, "2080-02-10")).map((membership) => membership.userId)
      expect(userIds).toContain(successor)
      expect(userIds).not.toContain(null as never)
    })

    test("keeps the Voices within a placement, which then belongs to nobody", async () => {
      const userId = await t.user()
      const choirId = await t.groupId("KK")
      expectSuccess(await placeSinger(t.db, { userId, choirId, voice: "B1", startDate: "2093-01-01" }))
      expectSuccess(await changeVoice(t.db, { userId, choirId, voice: "T1", date: "2093-02-01" }, "2093-01-01"))
      expectSuccess(await changeVoice(t.db, { userId, choirId, voice: "T2", date: "2093-09-01" }, "2093-01-01"))
      const before = await t.membershipsOf(userId)

      await erase(userId, "2093-06-01")

      const ids = new Set(before.map(({ id }) => id))
      const left = [
        ...(await t.membershipsIn(choirId)),
        ...(await t.membershipsIn(await t.groupId("KKB"))),
        ...(await t.membershipsIn(await t.groupId("KKT")))
      ].filter(({ id }) => ids.has(id))
      expect(left).toMatchObject([
        { userId: null, groupId: choirId, startDate: "2093-01-01", endDate: "2093-06-01" },
        { userId: null, voice: "B1", startDate: "2093-01-01", endDate: "2093-02-01" },
        { userId: null, voice: "T1", startDate: "2093-02-01", endDate: "2093-06-01" }
      ])
    })

    test("refuses to correct what is left", async () => {
      const { userId, choir, section, parent, ended } = await longServingSinger(2083)
      const placement = (await periodsOf(userId)).memberships.find(({ groupId }) => groupId === choir)
      await erase(userId, "2083-03-01")
      expect(await deleteChoirPlacement(t.db, { membershipId: placement?.id as string })).toEqual({
        success: false,
        error: "not-a-member"
      })

      expect(
        await correctDirectMembership(t.db, {
          membershipId: ended.id,
          groupId: section,
          startDate: "2083-01-16",
          endDate: "2083-02-15",
          voice: "B1"
        })
      ).toEqual({ success: false, error: "not-a-member" })
      expect(
        await correctAppointment(t.db, {
          appointmentId: parent.id,
          userId: await t.singer("B1"),
          positionCode: PositionCode.SectionParent,
          contextGroupId: section,
          startDate: "2083-02-02",
          endDate: "2083-03-01"
        })
      ).toEqual({ success: false, error: "not-holding-position" })
    })

    test("shows in a finished year that someone held the office or was a Helper", async () => {
      const chair = await t.user()
      const helper = await t.user()
      const board = await t.annualGroup(GroupType.Board, 2085)
      const committee = await t.annualGroup(GroupType.SocialCommittee, 2085)
      const dates = { startDate: "2085-07-01", endDate: "2086-07-01" }
      expectSuccess(
        await appointPosition(t.db, {
          userId: chair,
          positionCode: PositionCode.Chair,
          contextGroupId: board,
          organisationYear: 2085,
          ...dates
        })
      )
      expectSuccess(await addDirectMembership(t.db, { userId: helper, groupId: committee, ...dates }))
      await erase(chair, "2086-09-01")
      await erase(helper, "2086-09-01")

      const slots = await listPositionSlots(t.db, 2085, "2086-09-01")
      expect(slots.find(({ positionCode }) => positionCode === PositionCode.Chair)).toMatchObject({
        holders: [],
        erased: [dates]
      })
      const committees = await listCommittees(t.db, 2085, "2086-09-01")
      expect(committees.find(({ type }) => type === GroupType.SocialCommittee)).toMatchObject({
        members: [],
        erased: [dates]
      })
    })

    test("a period recorded under earlier rules does not stop the Erasure", async () => {
      const userId = await t.user()
      const board = await t.annualGroup(GroupType.Board, 2088)
      await t.db.transaction(async (tx) => {
        await tx.execute(sql`alter table direct_membership disable trigger direct_membership_policy_check`)
        await tx
          .insert(directMembership)
          .values({ userId, groupId: board, startDate: "2088-07-01", endDate: "2089-07-01" })
        await tx.execute(sql`alter table direct_membership enable trigger direct_membership_policy_check`)
      })

      await erase(userId, "2090-01-01")

      const left = await t.db.select().from(directMembership).where(eq(directMembership.groupId, board))
      expect(left).toMatchObject([{ userId: null }])
    })

    test("the database refuses an open-ended period that belongs to nobody", async () => {
      const { userId } = await longServingSinger(2091)
      await expect(t.db.delete(user).where(eq(user.id, userId)).execute()).rejects.toThrow()
      expect((await periodsOf(userId)).memberships).not.toHaveLength(0)
    })
  })
})

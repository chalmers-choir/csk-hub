import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eq } from "drizzle-orm"
import { associationMembership } from "@/core/db/schema/association-membership"
import { directMembership, positionAppointment } from "@/core/db/schema/org-structure"
import {
  appointPosition,
  correctAnnualAppointment,
  correctFluidAppointment,
  createOrganisationGroup
} from "./appointments"
import { departFromGroups, planDeparture } from "./departure"
import { addDirectMembership, changeDirectMembership, correctDirectMembership } from "./direct-membership"
import { correctChoirPlacement, recordChoirPlacement } from "./member-history"
import { placeSinger, startMembership } from "./membership"
import {
  createOrgStructureTestDatabase,
  expectSuccess,
  type OrgStructureTestDatabase,
  uniqueName
} from "./test-support"

const database = await createOrgStructureTestDatabase()
describe.skipIf(!database)("departure from CSK", () => {
  let t: OrgStructureTestDatabase

  beforeAll(async () => {
    t = database as OrgStructureTestDatabase
    expectSuccess(
      await createOrganisationGroup(t.db, { name: uniqueName("Parents"), type: GroupType.ParentsMeeting }, "4000-01-01")
    )
  })
  afterAll(async () => {
    await t.drop()
  })

  async function periodsOf(userId: string) {
    const [memberships, appointments] = await Promise.all([
      t.db.select().from(directMembership).where(eq(directMembership.userId, userId)),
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
    expectSuccess(await addDirectMembership(t.db, { userId, groupId: choir, startDate: "2071-05-01" }))

    expect((await planDeparture(t.db, { userId, today: "2071-05-01" })).memberships).toEqual([
      expect.objectContaining({ outcome: "cancel" })
    ])
    expectSuccess(await departFromGroups(t.db, { userId, today: "2071-05-01" }))
    expect((await periodsOf(userId)).memberships).toEqual([])
  })

  test("cancelling a planned Dirigent also removes the Choir Membership created for them", async () => {
    const userId = await t.user("Visiting conductor")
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
      await t.db.insert(associationMembership).values({ userId, status: "former" })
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
      expect(await startMembership(t.db, { userId, groupId: committee.id, startDate: "2073-01-01" })).toEqual({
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
      const board = expectSuccess(
        await createOrganisationGroup(
          t.db,
          { name: uniqueName("Board"), type: GroupType.Board, organisationYear: 2020 },
          "4000-01-01"
        )
      )
      expectSuccess(
        await placeSinger(t.db, { userId, choirId: await t.groupId("KK"), voice: "B1", startDate: "2020-01-01" })
      )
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
      await t.db.insert(associationMembership).values({ userId, status: "former" })
      const [placement] = (await periodsOf(userId)).memberships.filter((row) => row.groupId === section)
      const today = "2021-06-01"
      const correctPlacement = (endDate: string | null) =>
        correctDirectMembership(
          t.db,
          { membershipId: placement.id, groupId: section, startDate: "2020-01-05", endDate, voice: "B1" },
          today
        )
      const correctParent = (endDate: string | null) =>
        correctFluidAppointment(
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
        correctAnnualAppointment(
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
      await t.db.insert(associationMembership).values({ userId, status: "former" })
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
      const placed = expectSuccess(
        await placeSinger(t.db, { userId, choirId: choir, voice: "T1", startDate: "2074-01-01" })
      )
      const [membership] = await t.db
        .select()
        .from(directMembership)
        .where(eq(directMembership.groupId, placed.sectionId))
        .then((rows) => rows.filter((row) => row.userId === userId))
      await t.db.insert(associationMembership).values({ userId, status: "former" })

      expect(
        await changeDirectMembership(
          t.db,
          {
            membershipId: membership.id,
            date: "2074-02-01",
            groupId: await t.groupId("MKT2", "MK"),
            endDate: null,
            voice: "T2"
          },
          "2074-03-01"
        )
      ).toEqual({ success: false, error: "former-member" })
    })
  })
})

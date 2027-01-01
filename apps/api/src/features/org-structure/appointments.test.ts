import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eq, sql } from "drizzle-orm"
import { group } from "@/core/db/schema/org-structure"
import { appointPosition, correctAppointment, endAppointment, replaceAppointmentHolder } from "./appointments"
import { recordChoirPlacement } from "./choir-placements"
import { placeSinger } from "./singers"
import { addDirectMembership, removeDirectMembership } from "./direct-membership"
import { archiveGroup, createOrganisationGroup } from "./group-management"
import { listAppointmentsOfUser } from "./read-models/user-records"
import { createOrgStructureTestDatabase, expectSuccess, refusal } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()

/* Each test takes a year of its own, because a Position has one holder at a time. */
describe.skipIf(!database)("appointments", () => {
  const t = database as NonNullable<typeof database>
  let parentsMeeting: string

  beforeAll(async () => {
    parentsMeeting = await t.ongoingGroup(GroupType.ParentsMeeting)
  })
  afterAll(() => t.drop())

  async function holdersOn(groupId: string, date: string) {
    return (await t.membersOn(groupId, date)).map(({ userId }) => userId)
  }

  async function choirMember(choir: string, startDate: string) {
    const userId = await t.user()
    const choirId = await t.groupId(choir)
    expectSuccess(await recordChoirPlacement(t.db, { userId, choirId, startDate, endDate: null, voices: [] }))
    return { userId, choirId }
  }

  describe("what a Position grants", () => {
    test("a Board Position grants the Board and its committee, until the year ends", async () => {
      const board = await t.annualGroup(GroupType.Board, 2030)
      const committee = await t.annualGroup(GroupType.SocialCommittee, 2030)
      const userId = await t.user()
      const position = { positionCode: PositionCode.SocialCoordinator, contextGroupId: board, startDate: "2030-09-01" }
      expectSuccess(await appointPosition(t.db, { ...position, userId }))

      for (const groupId of [board, committee]) {
        expect(await holdersOn(groupId, "2030-08-31")).toEqual([])
        expect(await holdersOn(groupId, "2030-09-01")).toEqual([userId])
        expect(await holdersOn(groupId, "2031-06-30")).toEqual([userId])
        expect(await holdersOn(groupId, "2031-07-01")).toEqual([])
      }
      expect(await t.membershipsOf(userId)).toEqual([])
    })

    test("representatives of every Choir share one committee", async () => {
      const committee = await t.annualGroup(GroupType.ConcertCommittee, 2031)
      const representatives: string[] = []
      for (const choir of ["MK", "DK", "KK"]) {
        const { userId, choirId } = await choirMember(choir, "2031-07-01")
        expectSuccess(
          await appointPosition(t.db, {
            userId,
            positionCode: PositionCode.ChoirConcertMaster,
            contextGroupId: choirId,
            organisationYear: 2031,
            startDate: "2031-09-01"
          })
        )
        representatives.push(userId)
      }
      expect((await holdersOn(committee, "2031-10-01")).sort()).toEqual(representatives.sort())
    })

    test("Stämföräldrar and the Sekreterare meet in Föräldramötet, and only the Sekreterare's year ends", async () => {
      const board = await t.annualGroup(GroupType.Board, 2032)
      const [secretary, parent, section] = [await t.user(), await t.user(), await t.groupId("MKT1")]
      const startDate = "2032-07-01"
      expectSuccess(await placeSinger(t.db, { userId: parent, choirId: await t.groupId("MK"), voice: "T1", startDate }))
      expectSuccess(
        await appointPosition(t.db, {
          userId: secretary,
          positionCode: PositionCode.Secretary,
          contextGroupId: board,
          startDate
        })
      )
      expectSuccess(
        await appointPosition(t.db, {
          userId: parent,
          positionCode: PositionCode.SectionParent,
          contextGroupId: section,
          startDate
        })
      )
      expect((await holdersOn(parentsMeeting, "2033-06-30")).sort()).toEqual([secretary, parent].sort())
      expect(await holdersOn(parentsMeeting, "2033-07-01")).toEqual([parent])
    })

    test.each(["07-01", "09-01"])("taking a Position on 1 August replaces being a Helper from %s", async (from) => {
      const year = from === "07-01" ? 2033 : 2034
      const board = await t.annualGroup(GroupType.Board, year)
      const committee = await t.annualGroup(GroupType.SocialCommittee, year)
      const userId = await t.user()
      expectSuccess(await addDirectMembership(t.db, { userId, groupId: committee, startDate: `${year}-${from}` }))
      const position = { positionCode: PositionCode.SocialCoordinator, contextGroupId: board }
      expectSuccess(await appointPosition(t.db, { ...position, userId, startDate: `${year}-08-01` }))

      const helped = [{ startDate: `${year}-07-01`, endDate: `${year}-08-01` }]
      expect(await t.membershipsOf(userId)).toMatchObject(from === "07-01" ? helped : [])
      expect(await holdersOn(committee, `${year}-10-01`)).toEqual([userId])
    })
  })

  describe("what a Position requires", () => {
    test("a Choir's own Positions are for its members", async () => {
      const position = { positionCode: PositionCode.MusicLibrarian, contextGroupId: await t.groupId("MK") }
      const outsider = await t.user()
      expect(await appointPosition(t.db, { ...position, userId: outsider, startDate: "2035-07-01" })).toEqual(
        refusal("not-a-member")
      )
    })

    test("a Dirigent who is not in the Choir also joins it, without a Voice, and stays when the tenure ends", async () => {
      const userId = await t.user()
      const choirId = await t.groupId("MK")
      const position = { userId, positionCode: PositionCode.Conductor, contextGroupId: choirId }
      const tenure = { startDate: "2035-07-01", endDate: "2036-07-01" }
      expectSuccess(await appointPosition(t.db, { ...position, ...tenure }))
      const placement = { groupId: choirId, startDate: "2035-07-01", endDate: null, voice: null }
      expect(await t.membershipsOf(userId)).toMatchObject([placement])

      expectSuccess(await appointPosition(t.db, { ...position, startDate: "2037-01-01" }))
      expect(await t.membershipsOf(userId)).toMatchObject([placement])
    })

    test("a Dirigent's tenure that is already over places them for no longer than it lasted", async () => {
      const userId = await t.user()
      const choirId = await t.groupId("KK")
      const tenure = { startDate: "2001-01-01", endDate: "2003-01-01" }
      const position = { userId, positionCode: PositionCode.Conductor, contextGroupId: choirId }
      expectSuccess(await appointPosition(t.db, { ...position, ...tenure }))
      expect(await t.membershipsOf(userId)).toMatchObject([{ groupId: choirId, ...tenure }])
    })

    test("a Dirigent in the Choir for only part of the tenure is refused, when appointing and correcting", async () => {
      const { userId, choirId } = await choirMember("DK", "2036-01-01")
      const position = { userId, positionCode: PositionCode.Conductor, contextGroupId: choirId }
      expect(await appointPosition(t.db, { ...position, startDate: "2035-12-31" })).toEqual(refusal("not-a-member"))
      const { id: appointmentId } = expectSuccess(
        await appointPosition(t.db, { ...position, startDate: "2036-01-01", endDate: "2036-03-01" })
      )
      for (const correction of [{ startDate: "2035-12-31" }, { userId: await t.user(), startDate: "2036-01-01" }])
        expect(await correctAppointment(t.db, { appointmentId, ...position, ...correction })).toEqual(
          refusal("membership-dependency")
        )
    })

    test("Membership must cover the whole tenure, without a day's gap", async () => {
      const gigGroup = await t.ongoingGroup(GroupType.GigGroup)
      const member = { groupId: gigGroup, voice: "B1" } as const
      const leader = { positionCode: PositionCode.GigLeader, contextGroupId: gigGroup, startDate: "2038-09-01" }
      const [away, present] = [await t.singer("B1"), await t.singer("B1")]
      for (const [userId, returned] of [
        [away, "2039-01-02"],
        [present, "2039-01-01"]
      ] as const) {
        const first = { startDate: "2038-07-01", endDate: "2039-01-01" }
        expectSuccess(await addDirectMembership(t.db, { ...member, ...first, userId }))
        expectSuccess(await addDirectMembership(t.db, { ...member, userId, startDate: returned }))
      }
      expect(await appointPosition(t.db, { ...leader, userId: away })).toEqual(refusal("not-a-member"))
      expectSuccess(await appointPosition(t.db, { ...leader, userId: present }))
    })

    test("a Gigledare cannot leave the group while leading it, and stays in it afterwards", async () => {
      const gigGroup = await t.ongoingGroup(GroupType.GigGroup)
      const userId = await t.singer("B1")
      const membership = expectSuccess(
        await addDirectMembership(t.db, { userId, groupId: gigGroup, voice: "B1", startDate: "2024-01-01" })
      )
      const leader = expectSuccess(
        await appointPosition(t.db, {
          userId,
          positionCode: PositionCode.GigLeader,
          contextGroupId: gigGroup,
          startDate: "2024-06-15"
        })
      )
      const leaving = { membershipId: membership.id, date: "2024-08-01" }
      expect(await removeDirectMembership(t.db, leaving)).toEqual(refusal("membership-dependency"))

      expectSuccess(await endAppointment(t.db, { appointmentId: leader.id, endDate: "2024-08-01" }))
      expect(await t.membershipsOf(userId)).toMatchObject([{ endDate: null }])
      expectSuccess(await removeDirectMembership(t.db, leaving))
    })
  })

  describe("one holder at a time", () => {
    test("a Position can stand vacant, and is taken over on the day a tenure ends", async () => {
      const board = await t.annualGroup(GroupType.Board, 2040)
      const [first, second] = [await t.user(), await t.user()]
      const position = { positionCode: PositionCode.Chair, contextGroupId: board }
      const autumn = { startDate: "2040-09-01", endDate: "2041-01-01" }
      expectSuccess(await appointPosition(t.db, { ...position, ...autumn, userId: first }))
      expect(await appointPosition(t.db, { ...position, userId: second, startDate: "2040-12-31" })).toEqual(
        refusal("position-taken")
      )
      expectSuccess(await appointPosition(t.db, { ...position, userId: second, startDate: "2041-01-01" }))

      expect(await holdersOn(board, "2040-08-31")).toEqual([])
      expect(await holdersOn(board, "2040-12-31")).toEqual([first])
      expect(await holdersOn(board, "2041-01-01")).toEqual([second])
    })

    test("of two people appointed or taking over at once, one gets the Position", async () => {
      const board = await t.annualGroup(GroupType.Board, 2041)
      const position = { positionCode: PositionCode.Chair, contextGroupId: board }
      const users = [await t.user(), await t.user(), await t.user(), await t.user()]
      const appointed = await Promise.all(
        users.slice(0, 2).map((userId) => appointPosition(t.db, { ...position, userId, startDate: "2041-07-01" }))
      )
      expect(appointed.filter(({ success }) => success)).toHaveLength(1)
      expect(appointed).toContainEqual(refusal("position-taken"))

      const replaced = await Promise.all(
        users.slice(2).map((userId) => replaceAppointmentHolder(t.db, { ...position, userId, startDate: "2041-10-01" }))
      )
      expect(replaced.filter(({ success }) => success)).toHaveLength(1)
      expect(await holdersOn(board, "2041-09-30")).toHaveLength(1)
      expect(await holdersOn(board, "2041-10-01")).toHaveLength(1)
    })

    test("nobody holds two Board Positions, even when given both at once", async () => {
      const board = await t.annualGroup(GroupType.Board, 2042)
      const userId = await t.user()
      const results = await Promise.all(
        [PositionCode.Chair, PositionCode.Treasurer].map((positionCode) =>
          appointPosition(t.db, { userId, positionCode, contextGroupId: board, startDate: "2042-07-01" })
        )
      )
      expect(results.filter(({ success }) => success)).toHaveLength(1)
      expect(results).toContainEqual(refusal("already-holding-elected-post"))
    })

    test("a handover racing an appointment to the same Position does not deadlock", async () => {
      const board = await t.annualGroup(GroupType.Board, 2045)
      const [incumbent, appointee, successor] = [await t.user(), await t.user(), await t.user()]
      const position = { positionCode: PositionCode.Chair, contextGroupId: board, startDate: "2045-10-01" }
      expectSuccess(await appointPosition(t.db, { ...position, userId: incumbent, startDate: "2045-07-01" }))

      // Holding the Group stops the appointment once it has its Position lock, and lets the handover catch up.
      const { appointed, replaced } = await t.db.transaction(async (tx) => {
        await tx.select().from(group).where(eq(group.id, board)).for("update")
        const appointed = appointPosition(t.db, { ...position, userId: appointee })
        await waitForBlocked(1)
        const replaced = replaceAppointmentHolder(t.db, { ...position, userId: successor })
        await waitForBlocked(2)
        return { appointed, replaced }
      })
      expect(await appointed).toEqual(refusal("position-taken"))
      expectSuccess(await replaced)
      expect(await holdersOn(board, "2045-10-01")).toEqual([successor])
    })

    async function waitForBlocked(count: number) {
      for (let attempt = 0; attempt < 200; attempt++) {
        const { rows } = await t.db.execute<{ blocked: number }>(sql`
          SELECT count(*)::int AS blocked FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
        `)
        if ((rows[0]?.blocked ?? 0) >= count) return
        await new Promise((resolve) => setTimeout(resolve, 10))
      }
      throw new Error("The commands never blocked")
    }
  })

  describe("correcting a tenure", () => {
    test("a correction moves the holder, the year and the granted Groups together", async () => {
      const [wrongBoard, board] = [
        await t.annualGroup(GroupType.Board, 2050),
        await t.annualGroup(GroupType.Board, 2051)
      ]
      const committee = await t.annualGroup(GroupType.SocialCommittee, 2051)
      const [wrongHolder, holder] = [await t.user(), await t.user()]
      const positionCode = PositionCode.SocialCoordinator
      const { id: appointmentId } = expectSuccess(
        await appointPosition(t.db, {
          userId: wrongHolder,
          positionCode,
          contextGroupId: wrongBoard,
          startDate: "2050-07-01"
        })
      )
      const correction = {
        appointmentId,
        userId: holder,
        positionCode,
        contextGroupId: board,
        organisationYear: 2051,
        startDate: "2051-08-01",
        endDate: "2052-07-01"
      }

      const helper = expectSuccess(
        await addDirectMembership(t.db, { userId: holder, groupId: committee, startDate: "2051-07-01" })
      )
      expect(await correctAppointment(t.db, correction)).toEqual(refusal("already-holding-position"))
      expect(await holdersOn(wrongBoard, "2050-08-01")).toEqual([wrongHolder])

      expectSuccess(await removeDirectMembership(t.db, { membershipId: helper.id, date: "2051-08-01" }))
      expectSuccess(await correctAppointment(t.db, correction))
      expect(await listAppointmentsOfUser(t.db, wrongHolder)).toEqual([])
      expect(await listAppointmentsOfUser(t.db, holder)).toMatchObject([{ id: appointmentId }])
      expect(await holdersOn(board, "2051-08-01")).toEqual([holder])
      expect(await holdersOn(committee, "2051-08-01")).toEqual([holder])
    })

    test("a correction cannot give the Position to someone it is not for", async () => {
      await t.annualGroup(GroupType.ConcertCommittee, 2052)
      const { userId, choirId } = await choirMember("DK", "2052-07-01")
      const tenure = {
        userId,
        positionCode: PositionCode.ChoirConcertMaster,
        contextGroupId: choirId,
        organisationYear: 2052,
        startDate: "2052-09-01",
        endDate: "2053-07-01"
      }
      const { id: appointmentId } = expectSuccess(await appointPosition(t.db, tenure))
      expect(await correctAppointment(t.db, { ...tenure, appointmentId, userId: await t.user() })).toEqual(
        refusal("not-a-member")
      )
      expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([{ id: appointmentId }])
    })

    test("an ongoing tenure stays ongoing when its start is corrected", async () => {
      const [userId, section] = [await t.user(), await t.groupId("KKB")]
      const startDate = "2052-01-01"
      expectSuccess(await placeSinger(t.db, { userId, choirId: await t.groupId("KK"), voice: "B1", startDate }))
      const tenure = { userId, positionCode: PositionCode.SectionParent, contextGroupId: section }
      const { id: appointmentId } = expectSuccess(await appointPosition(t.db, { ...tenure, startDate: "2052-06-01" }))
      expectSuccess(
        await correctAppointment(t.db, { ...tenure, appointmentId, startDate: "2052-06-15", endDate: null })
      )
      expect(await listAppointmentsOfUser(t.db, userId)).toMatchObject([{ startDate: "2052-06-15", endDate: null }])
    })
  })

  test("a refused appointment leaves the caller's transaction usable, and nothing behind", async () => {
    const board = expectSuccess(
      await createOrganisationGroup(t.db, { type: GroupType.Board, organisationYear: 2060 }, "4000-10-22")
    ).id
    const [refused, holder] = [await t.user(), await t.user()]
    const tenure = { contextGroupId: board, startDate: "2060-07-01" }
    await t.db.transaction(async (tx) => {
      // Its committee has not been set up.
      const positionCode = PositionCode.SocialCoordinator
      expect(await appointPosition(tx, { ...tenure, positionCode, userId: refused })).toEqual(
        refusal("group-not-found")
      )
      expectSuccess(await appointPosition(tx, { ...tenure, positionCode: PositionCode.Chair, userId: holder }))
    })
    expect(await holdersOn(board, "2060-07-01")).toEqual([holder])
  })

  test("an archived Group takes tenures that are over, never an ongoing one", async () => {
    const gigGroup = await t.ongoingGroup(GroupType.GigGroup)
    const userId = await t.singer("B1")
    const past = { startDate: "2020-01-01", endDate: "2020-03-01" }
    const tenure = { userId, positionCode: PositionCode.GigLeader, contextGroupId: gigGroup, ...past }
    expectSuccess(await addDirectMembership(t.db, { userId, groupId: gigGroup, voice: "B1", ...past }))
    const { id: appointmentId } = expectSuccess(await appointPosition(t.db, tenure))
    expectSuccess(await archiveGroup(t.db, gigGroup))

    expectSuccess(await correctAppointment(t.db, { ...tenure, appointmentId, startDate: "2020-01-02" }))
    expect(await correctAppointment(t.db, { ...tenure, appointmentId, endDate: null })).toEqual(
      refusal("group-archived")
    )
  })

  test("a date that does not exist is refused", async () => {
    const board = await t.annualGroup(GroupType.Board, 2061)
    const position = { positionCode: PositionCode.Treasurer, contextGroupId: board }
    expect(await appointPosition(t.db, { ...position, userId: await t.user(), startDate: "2062-02-31" })).toEqual(
      refusal("invalid-date")
    )
  })
})

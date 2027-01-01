import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, grantsDuring, POSITION_DEFINITIONS, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"
import { and, eq } from "drizzle-orm"
import { group, position, positionAppointment, positionGrant } from "@/core/db/schema/org-structure"
import { createOrgStructureTestDatabase, expectSuccess, refusal } from "@test/org-structure"
import { appointmentMemberships } from "./appointment-grants"
import { appointPosition, correctAppointment, endAppointment } from "./appointments"
import { addDirectMembership } from "./direct-membership"
import { getParticipation } from "./read-models/participation"
import { listPositionSlots } from "./read-models/roster/positions"

const database = await createOrgStructureTestDatabase()

const LAST = 2070
const NEXT = LAST + 1

/* Invented rules, which change after 70/71. They are given to this file's catalogue and database alone. */
describe.skipIf(!database)("rules that change from a year", () => {
  const t = database as NonNullable<typeof database>
  const { ViceChair, Treasurer, SectionParent, MusicLibrarian, DeputySocialCoordinator } = PositionCode
  const original = { ...POSITION_DEFINITIONS }
  let parentsMeeting: string

  beforeAll(async () => {
    parentsMeeting = await t.ongoingGroup(GroupType.ParentsMeeting)
    await endGrant(ViceChair, GroupType.RecruitmentCommittee)
    await endGrant(SectionParent, GroupType.ParentsMeeting)
    const webTeam = { groupType: GroupType.WebTeam, firstYear: NEXT }
    POSITION_DEFINITIONS[Treasurer] = { ...original[Treasurer], grants: [...original[Treasurer].grants, webTeam] }
    await t.db.insert(positionGrant).values({ positionCode: Treasurer, ...webTeam })

    await limit(MusicLibrarian, { lastYear: LAST })
    await limit(DeputySocialCoordinator, { firstYear: NEXT })
  })
  afterAll(async () => {
    Object.assign(POSITION_DEFINITIONS, original)
    await t.drop()
  })

  async function endGrant(code: PositionCode, type: GroupType) {
    const grants = original[code].grants.map((grant) =>
      grant.groupType === type ? { ...grant, lastYear: LAST } : grant
    )
    POSITION_DEFINITIONS[code] = { ...original[code], grants }
    await t.db
      .update(positionGrant)
      .set({ lastYear: LAST })
      .where(and(eq(positionGrant.positionCode, code), eq(positionGrant.groupType, type)))
  }

  async function limit(code: PositionCode, years: { firstYear?: number; lastYear?: number }) {
    POSITION_DEFINITIONS[code] = { ...original[code], ...years }
    await t.db.update(position).set(years).where(eq(position.code, code))
  }

  async function holdersOn(groupId: string, date: string) {
    return (await t.membersOn(groupId, date)).map(({ userId }) => userId)
  }

  async function onBoard(positionCode: PositionCode, year: number) {
    const userId = await t.user()
    const contextGroupId = await t.annualGroup(GroupType.Board, year)
    expectSuccess(await appointPosition(t.db, { userId, positionCode, contextGroupId, startDate: `${year}-07-01` }))
    return userId
  }

  async function memberOf(groupName: string, voice?: VoiceDivision) {
    const userId = await t.user()
    const groupId = await t.groupId(groupName)
    expectSuccess(await addDirectMembership(t.db, { userId, groupId, voice, startDate: "2065-07-01" }))
    return { userId, groupId }
  }

  test("ending a grant leaves earlier years as they were", async () => {
    const before = await onBoard(ViceChair, LAST)
    const after = await onBoard(ViceChair, NEXT)
    expect(await holdersOn(await t.annualGroup(GroupType.RecruitmentCommittee, LAST), "2071-06-30")).toEqual([before])
    expect(await holdersOn(await t.annualGroup(GroupType.RecruitmentCommittee, NEXT), "2071-07-01")).toEqual([])
    expect(await holdersOn(await t.annualGroup(GroupType.Board, NEXT), "2071-07-01")).toEqual([after])
  })

  test("a new grant starts with its year and adds nobody to earlier ones", async () => {
    await onBoard(Treasurer, LAST)
    const after = await onBoard(Treasurer, NEXT)
    expect(await holdersOn(await t.annualGroup(GroupType.WebTeam, LAST), "2071-06-30")).toEqual([])
    expect(await holdersOn(await t.annualGroup(GroupType.WebTeam, NEXT), "2071-07-01")).toEqual([after])
  })

  test("a tenure that runs on across the change is granted only the part before it", async () => {
    const { userId, groupId } = await memberOf("MKT1", "T1")
    const { id } = expectSuccess(
      await appointPosition(t.db, {
        userId,
        positionCode: SectionParent,
        contextGroupId: groupId,
        startDate: "2070-09-01"
      })
    )
    expect(await holdersOn(parentsMeeting, "2070-08-31")).toEqual([])
    expect(await holdersOn(parentsMeeting, "2071-06-30")).toEqual([userId])
    expect(await holdersOn(parentsMeeting, "2071-07-01")).toEqual([])
    const { positions, groups } = await getParticipation(t.db, { userId, date: "2071-07-01" })
    expect(positions).toMatchObject([{ id, groupIds: [groupId] }])
    expect(groups.some((own) => own.groupId === parentsMeeting)).toBe(false)
  })

  test("the database and the catalogue work out the same grants", async () => {
    const grants = appointmentMemberships(t.db)
    const rows = await t.db
      .select({ id: grants.appointmentId, type: group.type, startDate: grants.startDate, endDate: grants.endDate })
      .from(grants)
      .innerJoin(group, eq(group.id, grants.groupId))
    const appointments = await t.db.select().from(positionAppointment)
    const expected = appointments.flatMap(({ id, positionCode, startDate, endDate }) =>
      grantsDuring(positionCode, { startDate, endDate }).map(({ groupType, ...period }) => ({
        id,
        type: groupType,
        ...period
      }))
    )
    const inOrder = (list: typeof rows) => list.toSorted((a, b) => `${a.id}${a.type}`.localeCompare(`${b.id}${b.type}`))
    // Two each from the first Vice ordförande and the second Kassör, and one from the others.
    expect(expected).toHaveLength(7)
    expect(inOrder(rows)).toEqual(inOrder(expected))
  })

  test("a Position ends with its last year, and its past tenures can still be recorded and corrected", async () => {
    const { userId, groupId: contextGroupId } = await memberOf("KK")
    const tenure = { userId, positionCode: MusicLibrarian, contextGroupId }
    const outside = refusal("position-outside-its-years")
    expect(await appointPosition(t.db, { ...tenure, startDate: "2071-07-01", endDate: null })).toEqual(outside)
    expect(await appointPosition(t.db, { ...tenure, startDate: "2070-07-01", endDate: null })).toEqual(outside)

    const { id } = expectSuccess(await appointPosition(t.db, { ...tenure, startDate: "2070-07-01" }))
    const stored = () => t.db.select().from(positionAppointment).where(eq(positionAppointment.id, id))
    expect(await stored()).toMatchObject([{ endDate: "2071-07-01" }])

    const corrected = { appointmentId: id, ...tenure, startDate: "2069-09-01" }
    expect(await correctAppointment(t.db, { ...corrected, endDate: "2071-07-02" })).toEqual(outside)
    expectSuccess(await correctAppointment(t.db, { ...corrected, endDate: "2071-06-01" }))
    expectSuccess(await endAppointment(t.db, { appointmentId: id, endDate: "2071-05-01" }))
    expect(await stored()).toMatchObject([{ startDate: "2069-09-01", endDate: "2071-05-01" }])
  })

  test("the database refuses a tenure outside a Position's years too", async () => {
    const row = {
      userId: await t.user(),
      positionCode: DeputySocialCoordinator,
      contextGroupId: await t.annualGroup(GroupType.SocialCommittee, LAST),
      organisationYear: LAST,
      startDate: "2070-07-01",
      endDate: "2071-07-01"
    }
    await expect(t.db.insert(positionAppointment).values(row).execute()).rejects.toMatchObject({
      cause: { constraint: "position_appointment_years_check" }
    })
  })

  test("a year lists only its own Positions, and those someone held", async () => {
    const codesIn = async (year: number, today: string) =>
      (await listPositionSlots(t.db, year, today)).map(({ positionCode }) => positionCode)
    expect(await codesIn(LAST, "2070-10-01")).not.toContain(DeputySocialCoordinator)
    expect(await codesIn(NEXT, "2070-10-01")).toContain(DeputySocialCoordinator)
    expect(await codesIn(LAST, "2070-10-01")).toContain(MusicLibrarian)
    expect(await codesIn(NEXT, "2071-10-01")).not.toContain(MusicLibrarian)
  })

  test("a Group type is granted once at a time, in years that are in order", async () => {
    const add = (years: { firstYear?: number; lastYear?: number }) =>
      t.db
        .insert(positionGrant)
        .values({ positionCode: ViceChair, groupType: GroupType.RecruitmentCommittee, ...years })
        .execute()
    await expect(add({ firstYear: LAST })).rejects.toMatchObject({
      cause: { constraint: "position_grant_years_excl" }
    })
    await expect(add({ firstYear: LAST + 5, lastYear: LAST + 4 })).rejects.toThrow()
    await expect(add({ firstYear: LAST + 5 })).resolves.toBeDefined()
  })
})

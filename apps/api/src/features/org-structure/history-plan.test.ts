import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import type { HistoryPlanEntry } from "@csk-hub/shared/features/org-structure/history-plan"
import { eq } from "drizzle-orm"
import { group } from "@/core/db/schema/org-structure"
import { appointPosition } from "./appointments"
import { recordMembership } from "./direct-membership"
import { archiveGroup, createOrganisationGroup } from "./group-management"
import { applyHistoryPlan, checkHistoryPlan } from "./history-plan"
import { listAppointmentsOfUser, listRecordedMembershipsOfUser } from "./read-models/user-records"
import { createOrgStructureTestDatabase, expectSuccess, uniqueName } from "@test/org-structure"

const source = "Annual meeting, §9"
const inKk: HistoryPlanEntry = {
  kind: "choir",
  choir: "kk",
  voices: [
    { voice: "A2", startDate: "2009-09-01" },
    { voice: "A1", startDate: "2012-01-10" }
  ],
  startDate: "2009-09-01",
  lastDay: "2014-06-30",
  source
}
const sectionParent: HistoryPlanEntry = {
  kind: "position",
  position: PositionCode.SectionParent,
  in: "KKA",
  startDate: "2010-01-01",
  lastDay: "2010-12-31",
  source
}
const committee = (year: number): HistoryPlanEntry => ({ kind: "committee", committee: "tour-committee", year, source })

const database = await createOrgStructureTestDatabase()
describe.skipIf(!database)("a history plan", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())
  beforeAll(async () => {
    expectSuccess(await createOrganisationGroup(t.db, { type: GroupType.ParentsMeeting }))
  })

  async function check(userId: string, entries: HistoryPlanEntry[]) {
    const result = await checkHistoryPlan(t.db, { userId, entries })
    if (!result) throw new Error("Expected the person to exist.")
    return result
  }
  const outcomes = async (userId: string, entries: HistoryPlanEntry[]) =>
    (await check(userId, entries)).results.map(({ status, reason }) => reason ?? status)

  const recordsOf = async (userId: string) => ({
    memberships: await listRecordedMembershipsOfUser(t.db, userId),
    appointments: await listAppointmentsOfUser(t.db, userId)
  })

  test("checking says what would be added, in any order, and saves nothing", async () => {
    const userId = await t.user()
    const entries = [committee(1971), sectionParent, inKk]
    const first = await check(userId, entries)
    expect(first.results.map(({ status }) => status)).toEqual(["new", "new", "new"])
    expect(await check(userId, entries)).toEqual(first)
    expect(await recordsOf(userId)).toEqual({ memberships: [], appointments: [] })
    // Not even the year it would have set up.
    expect(await t.db.select().from(group).where(eq(group.organisationYear, 1971))).toEqual([])
  })

  test("saving adds what was checked, which then reads as already recorded", async () => {
    const userId = await t.user()
    const gigGroup = uniqueName("Lucia")
    expectSuccess(await createOrganisationGroup(t.db, { type: GroupType.GigGroup, name: gigGroup }))
    const entries: HistoryPlanEntry[] = [
      { kind: "position", position: "gigledare", in: gigGroup, startDate: "2012-12-01", lastDay: "2012-12-13", source },
      { kind: "group", group: gigGroup, voice: "A1", startDate: "2012-12-01", lastDay: "2012-12-13", source },
      committee(1972),
      sectionParent,
      inKk
    ]
    const { revision } = await check(userId, entries)
    expectSuccess(await applyHistoryPlan(t.db, { userId, revision, entries }))
    const { memberships, appointments } = await recordsOf(userId)
    const [choirId, altos] = [await t.groupId("KK"), await t.groupId("KKA")]
    expect(memberships.filter(({ groupId }) => groupId === choirId)).toMatchObject([
      { startDate: "2009-09-01", endDate: "2014-07-01" }
    ])
    expect(memberships.filter(({ groupId }) => groupId === altos)).toMatchObject([
      { voice: "A1", startDate: "2012-01-10" },
      { voice: "A2", startDate: "2009-09-01" }
    ])
    expect(memberships).toHaveLength(5)
    expect(appointments.map(({ positionCode }) => positionCode).sort()).toEqual(["gigledare", "stamforalder"])
    expect(await outcomes(userId, entries)).toEqual(entries.map(() => "present"))
  })

  test("refuses what a rule forbids, while the rest can still be added", async () => {
    const holder = await t.user()
    const chair = { positionCode: PositionCode.Chair, organisationYear: 1973 }
    expectSuccess(await appointPosition(t.db, { ...chair, userId: holder, startDate: "1973-07-01" }))
    const userId = await t.user()
    const chaired: HistoryPlanEntry = { kind: "position", position: "ordforande", year: 1973, source }
    expect(
      await outcomes(userId, [chaired, sectionParent, { ...inKk, choir: "Kören" } as HistoryPlanEntry, committee(1973)])
    ).toEqual(["position-taken", "not-a-member", "group-not-found", "new"])
    // Their own tenure with other dates is not someone else's.
    expect(await outcomes(holder, [{ ...chaired, startDate: "1973-08-01" } as HistoryPlanEntry])).toEqual([
      "already-holding-position"
    ])
  })

  test("refuses a name that several Groups share", async () => {
    const name = uniqueName("Twice")
    const create = () => createOrganisationGroup(t.db, { type: GroupType.GigGroup, name })
    const { id: groupId } = expectSuccess(await create())
    expectSuccess(await archiveGroup(t.db, groupId))
    expectSuccess(await create())
    expect(await outcomes(await t.user(), [{ kind: "group", group: name, startDate: "2012-12-01", source }])).toEqual([
      "group-name-ambiguous"
    ])
  })

  test("never changes a record that is already there", async () => {
    const userId = await t.user()
    const target = { groupType: GroupType.SocialCommittee, organisationYear: 1974 }
    expectSuccess(await recordMembership(t.db, { userId, target, startDate: "1974-07-01" }))
    // Taking this Position would otherwise end their time as a Helper.
    const midYear = { kind: "position", position: "sexmastare", year: 1974, startDate: "1975-01-01", source } as const
    expect(await outcomes(userId, [midYear])).toEqual(["already-member"])
  })

  test("saves nothing when one entry is refused, or when the history changed since the check", async () => {
    const userId = await t.user()
    const { revision } = await check(userId, [committee(1975)])
    expect(await applyHistoryPlan(t.db, { userId, revision, entries: [committee(1975), sectionParent] })).toEqual({
      success: false,
      error: "not-a-member"
    })
    expect((await recordsOf(userId)).memberships).toEqual([])

    const target = { groupType: GroupType.WebTeam, organisationYear: 1976 }
    expectSuccess(await recordMembership(t.db, { userId, target, startDate: "1976-07-01" }))
    expect(await applyHistoryPlan(t.db, { userId, revision, entries: [committee(1975)] })).toEqual({
      success: false,
      error: "history-changed"
    })
  })

  test("two plans that name the same Positions in opposite order don't block each other", async () => {
    const held = (position: "ordforande" | "kassor", year: number): HistoryPlanEntry => ({
      kind: "position",
      position,
      year,
      source
    })
    const entries = [held("ordforande", 1977), held("kassor", 1978)]
    const [one, two] = [await t.user(), await t.user()]
    const [a, b] = [await check(one, entries), await check(two, entries)]
    const results = await Promise.all([
      applyHistoryPlan(t.db, { userId: one, revision: a.revision, entries }),
      applyHistoryPlan(t.db, { userId: two, revision: b.revision, entries: entries.toReversed() })
    ])
    expect(results.filter(({ success }) => success)).toHaveLength(1)
  })

  test("an unknown person has no history to check", async () => {
    expect(await checkHistoryPlan(t.db, { userId: "nobody", entries: [inKk] })).toBeNull()
  })
})

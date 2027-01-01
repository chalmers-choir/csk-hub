import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { slotsGranting } from "@csk-hub/shared/features/org-structure/roster"
import { eq } from "drizzle-orm"
import { user } from "@/core/db/schema/auth"
import { addDirectMembership } from "../../direct-membership"
import { archiveGroup, createOrganisationGroup } from "../../group-management"
import { addGroupMembers, fillPosition } from "../../roster-commands"
import { placeSinger } from "../../singers"
import { createOrgStructureTestDatabase, expectSuccess } from "@test/org-structure"
import { associationMembership } from "@/core/db/schema/association-membership"
import { listChoirs } from "./choirs"
import { listCommittees, listOrganisationYears } from "./committees"
import { getGigGroup } from "./gig-groups"
import { listPeople } from "./people"
import { listPositionSlots } from "./positions"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("rosters and Positions by year", () => {
  const t = database as NonNullable<typeof database>
  const TODAY = "2060-11-25"
  afterAll(() => t.drop())
  let singer: string
  let deactivated: string

  beforeAll(async () => {
    singer = await t.singer("B2")
    deactivated = await t.user("Inactive")
    expectSuccess(
      await placeSinger(t.db, {
        userId: singer,
        choirId: await t.groupId("MK"),
        voice: "B1",
        startDate: "2055-08-20"
      })
    )
    expectSuccess(
      await addGroupMembers(
        t.db,
        {
          target: { groupType: GroupType.NominationCommittee, organisationYear: 2060 },
          members: [{ userId: singer }, { userId: deactivated }],
          startDate: "2060-07-01"
        },
        TODAY
      )
    )
    expectSuccess(
      await fillPosition(
        t.db,
        { userId: deactivated, positionCode: PositionCode.Chair, organisationYear: 2060, startDate: "2060-07-01" },
        TODAY
      )
    )
    await t.db.update(user).set({ banned: true }).where(eq(user.id, deactivated))
  })

  test("people carry membership status, placements and every Voice they can sing; Deactivated Users are left out", async () => {
    await t.db.insert(associationMembership).values({ userId: singer, status: "passive", startDate: "2020-01-01" })
    const people = await listPeople(t.db, TODAY)
    expect(people.find(({ id }) => id === singer)).toMatchObject({
      associationStatus: "passive",
      choirs: [{ name: "MK" }],
      placements: [{ singsAs: "MKB1", voice: "B1", divided: true, choirSince: "2055-08-20" }],
      voices: ["B1", "B2"]
    })
    expect(people.some(({ id }) => id === deactivated)).toBe(false)
  })

  test("Choirs and Sections come in reference order", async () => {
    const choirs = await listChoirs(t.db)
    expect(choirs.map(({ name }) => name)).toEqual(["MK", "DK", "KK"])
    expect(choirs[1]?.sections.map(({ name }) => name)).toEqual(["DKS1", "DKS2", "DKA1", "DKA2"])
  })

  test("every Position is listed, vacant or not, and an Inactive holder is marked rather than hidden", async () => {
    const slots = await listPositionSlots(t.db, 2060, TODAY)
    // Eight Board offices, two committee offices, four per Choir and one per Section.
    expect(slots).toHaveLength(8 + 2 + 3 * 4 + 12)
    expect(slots.find(({ positionCode }) => positionCode === PositionCode.Chair)?.holders).toMatchObject([
      { userId: deactivated, deactivated: true }
    ])
    expect(slotsGranting(slots, GroupType.GigCommittee, 2060).map(({ positionCode }) => positionCode)).toEqual([
      PositionCode.OrganisationGigCoordinator,
      PositionCode.ChoirGigCoordinator,
      PositionCode.ChoirGigCoordinator,
      PositionCode.ChoirGigCoordinator
    ])
  })

  test("a year nobody has set up still shows its empty Positions and committees", async () => {
    expect(await listOrganisationYears(t.db, TODAY)).toEqual([2060, 2061])
    const chair = (await listPositionSlots(t.db, 2061, TODAY)).find(
      ({ positionCode }) => positionCode === PositionCode.Chair
    )
    expect(chair).toMatchObject({ contextGroupId: null, holders: [] })
    const committees = await listCommittees(t.db, 2061, TODAY)
    expect(committees.find(({ key }) => key === GroupType.NominationCommittee)).toMatchObject({
      groupId: null,
      members: []
    })
  })

  test("a roster leaves out Inactive Users until its year is over", async () => {
    const members = async (today: string) =>
      (await listCommittees(t.db, 2060, today)).find(({ key }) => key === GroupType.NominationCommittee)?.members
    expect(await members(TODAY)).toMatchObject([{ userId: singer, choirs: [{ name: "MK" }] }])
    expect((await members("2061-07-01"))?.map(({ userId }) => userId).sort()).toEqual([deactivated, singer].sort())
  })

  test("ongoing committees and Other Groups belong to no year", async () => {
    const other = expectSuccess(await createOrganisationGroup(t.db, { name: "Jubilee", type: GroupType.Other })).id
    const committees = await listCommittees(t.db, 2061, TODAY)
    expect(committees.filter(({ organisationYear }) => organisationYear === null).map(({ key }) => key)).toEqual([
      other
    ])
  })

  test("a finished year shows the committees without a year that had members then, and only those members", async () => {
    const create = async (name: string) =>
      expectSuccess(await createOrganisationGroup(t.db, { name, type: GroupType.AnniversaryCommittee })).id
    const archived = await create("Archived")
    const running = await create("Running")
    await create("Without members")
    const early = await t.user("Early")
    for (const period of [
      { userId: early, groupId: archived, startDate: "2049-09-01" as const, endDate: "2050-06-01" as const },
      { userId: singer, groupId: archived, startDate: "2050-09-01" as const },
      { userId: singer, groupId: running, startDate: "2051-08-01" as const }
    ])
      expectSuccess(await addDirectMembership(t.db, period))
    // Archiving leaves the Membership open, but it counts no further.
    expectSuccess(await archiveGroup(t.db, archived, "2051-03-01"))

    const shownIn = async (year: number) =>
      (await listCommittees(t.db, year, TODAY))
        .filter(({ organisationYear }) => organisationYear === null)
        .map(({ name, active, members }) => [name, active, members.map(({ userId }) => userId)])
    expect(await shownIn(2048)).toEqual([])
    expect(await shownIn(2049)).toEqual([["Archived", false, [early]]])
    expect(await shownIn(2050)).toEqual([["Archived", false, [singer]]])
    expect(await shownIn(2051)).toEqual([["Running", true, [singer]]])
    expect((await shownIn(2060)).map(([name]) => name)).not.toContain("Archived")

    const years = await listOrganisationYears(t.db, TODAY)
    expect(years).toEqual(expect.arrayContaining([2049, 2050, 2051, 2060]))
    expect(years).not.toContain(2048)
  })

  test("a gig group shows its line-up and Gigledare", async () => {
    const groupId = expectSuccess(await createOrganisationGroup(t.db, { name: "Line-up", type: GroupType.GigGroup })).id
    expectSuccess(await addDirectMembership(t.db, { userId: singer, groupId, voice: "B2", startDate: "2060-01-01" }))
    expectSuccess(
      await fillPosition(
        t.db,
        { userId: singer, positionCode: PositionCode.GigLeader, contextGroupId: groupId, startDate: TODAY },
        TODAY
      )
    )
    expect(await getGigGroup(t.db, groupId, TODAY)).toMatchObject({
      members: [{ userId: singer, voice: "B2" }],
      leader: { holders: [{ userId: singer }] }
    })
    expect(await getGigGroup(t.db, await t.groupId("MK"), TODAY)).toBeNull()
  })
})

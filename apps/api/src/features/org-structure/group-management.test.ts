import { afterAll, describe, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eq } from "drizzle-orm"
import { group } from "@/core/db/schema/org-structure"
import { appointPosition } from "./appointments"
import { addDirectMembership } from "./direct-membership"
import {
  archiveGroup,
  createChoir,
  createOrganisationGroup,
  prepareOrganisationYear,
  renameGroup
} from "./group-management"
import { listAppointmentsOfUser } from "./read-models/user-records"
import { createOrgStructureTestDatabase, expectSuccess, refusal, uniqueName } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("Groups", () => {
  const t = database as NonNullable<typeof database>
  const FAR_AHEAD = "4000-10-22"
  afterAll(() => t.drop())

  const groupsOf = (year: number) => t.db.select().from(group).where(eq(group.organisationYear, year))

  test("a Choir has exactly four Sections, none of which sings another's Voice", async () => {
    const name = uniqueName("Choir")
    const voices = (...sections: ("S" | "A" | "T" | "B" | "B1")[]) => sections.map((voice) => ({ voice }))
    expect(await createChoir(t.db, { name, sections: voices("S") })).toEqual(refusal("section-count"))
    expect(await createChoir(t.db, { name, sections: voices("B", "B1", "S", "A") })).toEqual(
      refusal("voice-in-several-sections")
    )
    expect(await t.db.select().from(group).where(eq(group.name, name))).toEqual([])

    const { choirId } = expectSuccess(await createChoir(t.db, { name, sections: voices("S", "A", "T", "B") }))
    expect(await t.db.select().from(group).where(eq(group.choirId, choirId))).toHaveLength(4)
  })

  test("setting up a year creates each annual Group once, and carries nobody over", async () => {
    const existing = expectSuccess(
      await createOrganisationGroup(t.db, { type: GroupType.SocialCommittee, organisationYear: 2026 }, FAR_AHEAD)
    )
    const helped = { userId: await t.user(), groupId: existing.id, startDate: "2026-09-01" }
    expectSuccess(await addDirectMembership(t.db, helped))

    const [first, second] = await Promise.all([
      prepareOrganisationYear(t.db, 2026, FAR_AHEAD),
      prepareOrganisationYear(t.db, 2026, FAR_AHEAD)
    ])
    expect(expectSuccess(first)).toEqual(expectSuccess(second))
    expect(expectSuccess(first)).toContainEqual({ id: existing.id, type: GroupType.SocialCommittee })
    expect(await groupsOf(2026)).toHaveLength(9)

    const next = await t.annualGroup(GroupType.SocialCommittee, 2027)
    expect(await t.membershipsIn(existing.id)).toHaveLength(1)
    expect(await t.membershipsIn(next)).toEqual([])
  })

  test("the next year opens on 1 July, and no year after it", async () => {
    expect(await prepareOrganisationYear(t.db, 2029, "2028-06-30")).toEqual(refusal("organisation-year-too-far-ahead"))
    expect(await groupsOf(2029)).toEqual([])
    expectSuccess(await prepareOrganisationYear(t.db, 2029, "2028-07-01"))
    const board = { type: GroupType.Board, organisationYear: 2030 }
    expect(await createOrganisationGroup(t.db, board, "2028-07-01")).toEqual(refusal("organisation-year-too-far-ahead"))
    expectSuccess(await createOrganisationGroup(t.db, { ...board, organisationYear: 2001 }, "2028-07-01"))
  })

  test("there is one Board a year and one Föräldramöte, but any number of gig groups", async () => {
    const boards = await Promise.all(
      [1, 2].map(() => createOrganisationGroup(t.db, { type: GroupType.Board, organisationYear: 2032 }, FAR_AHEAD))
    )
    expect(boards.filter(({ success }) => success)).toHaveLength(1)
    expect(boards).toContainEqual(refusal("group-name-taken"))

    expectSuccess(await createOrganisationGroup(t.db, { type: GroupType.ParentsMeeting }))
    expect(await createOrganisationGroup(t.db, { type: GroupType.ParentsMeeting })).toEqual(
      refusal("committee-already-active")
    )
  })

  test("a book committee is appointed again once the last one is archived, and several anniversaries can run", async () => {
    const appoint = (type: GroupType, name: string) => createOrganisationGroup(t.db, { type, name })
    const first = expectSuccess(await appoint(GroupType.GreenBookCommittee, "Gröna boken-kommittén 2024"))
    expect(await appoint(GroupType.GreenBookCommittee, "Too early")).toEqual(refusal("committee-already-active"))
    expectSuccess(await archiveGroup(t.db, first.id))
    expectSuccess(await appoint(GroupType.GreenBookCommittee, "Gröna boken-kommittén 2029"))

    expectSuccess(await appoint(GroupType.AnniversaryCommittee, "Jubileumskommittén 155 år"))
    expectSuccess(await appoint(GroupType.AnniversaryCommittee, "Jubileumskommittén DK 40 år"))
    const [archived] = await t.db.select().from(group).where(eq(group.id, first.id))
    expect(archived).toMatchObject({ active: false, archivedOn: stockholmToday() })
    await t.ongoingGroup(GroupType.GigGroup)
    await t.ongoingGroup(GroupType.GigGroup)
  })

  test("an annual Group needs its year", async () => {
    expect(await createOrganisationGroup(t.db, { type: GroupType.SocialCommittee })).toEqual(refusal("period-conflict"))
  })

  test("a Group that is named has a name of its own, and an annual one is named by its year", async () => {
    const name = uniqueName("Other")
    const { id: groupId } = expectSuccess(await createOrganisationGroup(t.db, { name, type: GroupType.Other }))
    expect(await createOrganisationGroup(t.db, { name, type: GroupType.Other })).toEqual(refusal("group-name-taken"))
    expect(await renameGroup(t.db, { groupId, name: " " })).toEqual(refusal("invalid-group-name"))

    const webTeam = await t.annualGroup(GroupType.WebTeam, 2031)
    expect(await renameGroup(t.db, { groupId: webTeam, name })).toEqual(refusal("group-name-derived"))
    expect(await renameGroup(t.db, { groupId: await t.groupId("MKB1"), name })).toEqual(refusal("group-name-derived"))
  })

  test("archiving keeps everyone's Memberships and planned Positions", async () => {
    const groupId = await t.ongoingGroup(GroupType.GigGroup)
    const userId = await t.singer("B1")
    expectSuccess(await addDirectMembership(t.db, { userId, groupId, voice: "B1", startDate: "2030-01-01" }))
    expectSuccess(
      await appointPosition(t.db, {
        userId,
        positionCode: PositionCode.GigLeader,
        contextGroupId: groupId,
        startDate: "2030-02-01"
      })
    )
    const [memberships, appointments] = [await t.membershipsOf(userId), await listAppointmentsOfUser(t.db, userId)]
    expectSuccess(await archiveGroup(t.db, groupId))
    expect(await t.membershipsOf(userId)).toEqual(memberships)
    expect(await listAppointmentsOfUser(t.db, userId)).toEqual(appointments)
    expect(await archiveGroup(t.db, groupId)).toEqual(refusal("group-archived"))
  })

  test("Sections are archived with their Choir, and annual Groups end with their year", async () => {
    const [choirId, sectionId] = [await t.groupId("KK"), await t.groupId("KKB")]
    expect(await archiveGroup(t.db, sectionId)).toEqual(refusal("section-archived-with-choir"))
    expectSuccess(await archiveGroup(t.db, choirId))
    expect(await t.db.select().from(group).where(eq(group.id, sectionId))).toMatchObject([{ active: false }])

    const board = await t.annualGroup(GroupType.Board, 2033)
    expect(await archiveGroup(t.db, board)).toEqual(refusal("annual-group-lifecycle-derived"))
  })
})

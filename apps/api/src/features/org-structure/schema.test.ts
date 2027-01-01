import { afterAll, describe, expect, test } from "bun:test"
import { GROUP_POLICIES, GroupType, POSITION_DEFINITIONS, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eq, sql } from "drizzle-orm"
import {
  choirPlacement,
  directMembership,
  group,
  groupTypePolicy,
  position,
  positionAppointment,
  positionGrant,
  voicePeriod
} from "@/core/db/schema/org-structure"
import { createOrganisationGroup } from "./group-management"
import { createOrgStructureTestDatabase, expectSuccess } from "@test/org-structure"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("final organisation schema", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())

  test("the rule tables match the complete catalogue", async () => {
    const codes = await t.db.execute<{ code: string }>(sql`
      SELECT unnest(enum_range(NULL::group_type))::text AS code
    `)
    expect(codes.rows.map(({ code }) => code)).toEqual(Object.values(GroupType))

    const policies = await t.db.select().from(groupTypePolicy)
    expect(new Map(policies.map(({ type, ...policy }) => [type, policy]))).toEqual(
      new Map(
        Object.values(GroupType).map((type) => {
          const { scope, lifetime, directMembership } = GROUP_POLICIES[type]
          return [type, { scope, lifetime, directMembership }]
        })
      )
    )

    const positions = await t.db.select().from(position)
    expect(new Map(positions.map(({ code, ...definition }) => [code, definition]))).toEqual(
      new Map(
        Object.values(PositionCode).map((code) => {
          const { context, endPolicy, firstYear = null, lastYear = null } = POSITION_DEFINITIONS[code]
          return [code, { contextType: context, endPolicy, firstYear, lastYear }]
        })
      )
    )

    const grants = await t.db.select().from(positionGrant)
    const asText = (code: string, type: string, firstYear?: number | null, lastYear?: number | null) =>
      `${code} ${type} ${firstYear ?? ""}-${lastYear ?? ""}`
    expect(grants.map((row) => asText(row.positionCode, row.groupType, row.firstYear, row.lastYear)).sort()).toEqual(
      Object.entries(POSITION_DEFINITIONS)
        .flatMap(([code, definition]) =>
          definition.grants.map((grant) => asText(code, grant.groupType, grant.firstYear, grant.lastYear))
        )
        .sort()
    )
  })

  test("one person holds one elected post at a time, whatever the writer says the context is", async () => {
    const contextGroupId = await t.annualGroup(GroupType.Board, 2045)
    const appointment = {
      userId: await t.user(),
      contextGroupId,
      organisationYear: 2045,
      startDate: "2045-07-01",
      endDate: "2046-07-01"
    }
    await t.db.insert(positionAppointment).values({ ...appointment, positionCode: PositionCode.Chair })
    await expect(
      t.db
        .insert(positionAppointment)
        .values({ ...appointment, positionCode: PositionCode.Treasurer, contextType: GroupType.Choir })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "position_appointment_board_excl" } })
  })

  test("a Choir placement holds Voices that its Sections sing, within its dates", async () => {
    const userId = await t.user()
    const choirId = await t.groupId("MK")
    const sectionId = await t.groupId("MKB1")
    const insert = (values: Partial<typeof voicePeriod.$inferInsert>) =>
      t.db
        .insert(voicePeriod)
        .values({ placementId, startDate: "2025-01-01", sectionId, voice: "B1", ...values })
        .execute()
    const refusedBy = (constraint: string) => ({ cause: { constraint } })

    const period = { userId, choirId, startDate: "2025-01-01", endDate: "2026-01-01" }
    const [placement] = await t.db.insert(choirPlacement).values(period).returning()
    const placementId = placement?.id as string
    await expect(
      t.db
        .insert(choirPlacement)
        .values({ ...period, startDate: "2025-12-31", endDate: null })
        .execute()
    ).rejects.toMatchObject(refusedBy("choir_placement_overlap_excl"))

    for (const values of [{ voice: "B2" }, { sectionId: await t.groupId("KKB") }] as const)
      await expect(insert(values)).rejects.toMatchObject(refusedBy("voice_period_section_check"))
    await expect(insert({ sectionId: null })).rejects.toMatchObject(refusedBy("voice_period_voice_check"))
    for (const startDate of ["2024-12-31", "2026-01-01"])
      await expect(insert({ startDate })).rejects.toMatchObject(refusedBy("voice_period_range_check"))
    await insert({ startDate: "2025-06-01" })
    await expect(insert({ startDate: "2025-06-01" })).rejects.toMatchObject(refusedBy("voice_period_start_unique"))

    const update = (values: Partial<typeof choirPlacement.$inferInsert>) =>
      t.db.update(choirPlacement).set(values).where(eq(choirPlacement.id, placementId)).execute()
    await expect(update({ endDate: "2025-06-01" })).rejects.toMatchObject(refusedBy("voice_period_range_check"))
    await expect(update({ choirId: await t.groupId("KK") })).rejects.toMatchObject(
      refusedBy("voice_period_section_check")
    )
  })

  test("direct Memberships of one Group never overlap, and none is of a Choir or Section", async () => {
    const userId = await t.user()
    const groupId = await t.ongoingGroup(GroupType.Other)
    const insert = (values: Partial<typeof directMembership.$inferInsert>) =>
      t.db
        .insert(directMembership)
        .values({ userId, groupId, startDate: "2025-01-01", ...values })
        .execute()
    await insert({})
    await expect(insert({ startDate: "2025-06-01", endDate: "2025-08-01" })).rejects.toMatchObject({
      cause: { constraint: "direct_membership_overlap_excl" }
    })
    for (const values of [
      { groupId: await t.groupId("KK") },
      { groupId: await t.groupId("KKB"), voice: "B1" as const }
    ])
      await expect(insert(values)).rejects.toMatchObject({ cause: { constraint: "direct_membership_policy_check" } })
  })

  test("gig Voice divisions are required by storage and other non-Section Groups reject them", async () => {
    const groupId = expectSuccess(
      await createOrganisationGroup(t.db, { name: "Schema gig", type: GroupType.GigGroup })
    ).id
    const userId = await t.user()
    await expect(
      t.db.insert(directMembership).values({ userId, groupId, startDate: "2026-09-01" }).execute()
    ).rejects.toMatchObject({ cause: { constraint: "direct_membership_voice_check" } })
    await expect(
      t.db
        .insert(directMembership)
        .values({
          userId,
          groupId,
          startDate: "2026-09-01",
          voice: "B1"
        })
        .execute()
    ).resolves.toBeDefined()
    await expect(
      t.db
        .update(directMembership)
        .set({ voice: null })
        .where(sql`group_id = ${groupId}`)
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "direct_membership_voice_check" } })
    await expect(
      t.db
        .insert(directMembership)
        .values({
          userId,
          groupId: await t.ongoingGroup(GroupType.Other),
          startDate: "2026-09-01",
          voice: "B1"
        })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "direct_membership_voice_check" } })
  })

  test("an annual Group's members leave with its year, and a Position-only Group stores none", async () => {
    const archives = await t.annualGroup(GroupType.Archives, 2035)
    const board = await t.annualGroup(GroupType.Board, 2035)
    const userId = await t.user()
    await expect(
      t.db.insert(directMembership).values({ userId, groupId: archives, startDate: "2035-07-01" }).execute()
    ).rejects.toMatchObject({ cause: { constraint: "direct_membership_annual_check" } })
    await expect(
      t.db
        .insert(directMembership)
        .values({ userId, groupId: board, startDate: "2035-07-01", endDate: "2036-07-01" })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "direct_membership_policy_check" } })
  })

  test("appointments reject unknown Position codes and annual dates outside their Group year", async () => {
    const boardId = expectSuccess(
      await createOrganisationGroup(
        t.db,
        { name: "Schema Board", type: GroupType.Board, organisationYear: 2040 },
        "4000-10-22"
      )
    ).id
    const userId = await t.user()
    await expect(
      t.db
        .insert(positionAppointment)
        .values({
          userId,
          positionCode: "invented-post" as PositionCode,
          contextGroupId: boardId,
          organisationYear: 2040,
          startDate: "2040-07-01",
          endDate: "2041-07-01"
        })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "position_appointment_policy_check" } })
    await expect(
      t.db
        .insert(positionAppointment)
        .values({
          userId,
          positionCode: PositionCode.Chair,
          contextGroupId: boardId,
          organisationYear: 2040,
          startDate: "2040-06-30",
          endDate: "2041-07-01"
        })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "position_appointment_annual_check" } })
  })

  test("a Section cannot be given a name of its own", async () => {
    await expect(
      t.db
        .update(group)
        .set({ name: "Custom basses" })
        .where(sql`id = ${await t.groupId("MKB1")}`)
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "group_name_policy_check" } })
  })

  test("known Group types require their fixed scope and annual identity", async () => {
    await expect(
      t.db.insert(group).values({ name: "Missing year", type: GroupType.Board }).execute()
    ).rejects.toMatchObject({
      cause: { constraint: "group_organisation_policy_check" }
    })
    await expect(
      t.db
        .insert(group)
        .values({
          name: "Choir-owned Board",
          type: GroupType.Board,
          choirId: await t.groupId("MK"),
          organisationYear: 2042
        })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "group_organisation_policy_check" } })
  })
})

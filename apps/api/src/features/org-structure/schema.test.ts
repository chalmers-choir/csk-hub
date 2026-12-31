import { afterAll, describe, expect, test } from "bun:test"
import { GROUP_POLICIES, GroupType, POSITION_DEFINITIONS, PositionCode } from "@csk-hub/shared/core/org-structure"
import { sql } from "drizzle-orm"
import { directMembership, group, positionAppointment } from "@/core/db/schema/org-structure"
import { createOrganisationGroup } from "./group-management"
import { createOrgStructureTestDatabase, expectSuccess } from "./test-support"

const database = await createOrgStructureTestDatabase()

describe.skipIf(!database)("final organisation schema", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())

  test("a fresh migration contains only the final organisation representation", async () => {
    const result = await t.db.execute<Record<string, unknown>>(sql`
      SELECT to_regclass('public.group_member') AS old_membership,
             to_regclass('public.position') AS old_position,
             to_regclass('public.position_holder') AS old_holding,
             to_regclass('public.group_type_position') AS old_applicability,
             to_regclass('public.position_group') AS old_restriction,
             EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'group' AND column_name = 'uses_appointment_model') AS has_marker
    `)
    expect(result.rows[0]).toEqual({
      old_membership: null,
      old_position: null,
      old_holding: null,
      old_applicability: null,
      old_restriction: null,
      has_marker: false
    })
  })

  test("stored Group codes and SQL policies match the complete catalogue", async () => {
    const codes = await t.db.execute<{ code: string }>(sql`
      SELECT unnest(enum_range(NULL::group_type))::text AS code
    `)
    expect(codes.rows.map(({ code }) => code)).toEqual(Object.values(GroupType))
    for (const type of Object.values(GroupType)) {
      const result = await t.db.execute<{ policy: unknown }>(sql`
        SELECT organisation_group_policy(${type}) AS policy
      `)
      expect(result.rows[0]?.policy).toEqual(GROUP_POLICIES[type])
    }
    for (const code of Object.values(PositionCode)) {
      const result = await t.db.execute<{ policy: unknown }>(sql`
        SELECT organisation_position_policy(${code}) AS policy
      `)
      expect(result.rows[0]?.policy).toMatchObject(POSITION_DEFINITIONS[code])
    }
    await expect(t.db.execute(sql`SELECT 'Gigmästeri'::group_type`).execute()).rejects.toBeDefined()
  })

  test("Section Voice containment and direct period overlap are database enforced", async () => {
    const userId = await t.user()
    const sectionId = await t.groupId("MKB1")
    await expect(
      t.db
        .insert(directMembership)
        .values({ userId, groupId: sectionId, startDate: "2025-01-01", voice: "B2" })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "direct_membership_voice_check" } })
    await t.db.insert(directMembership).values({ userId, groupId: sectionId, startDate: "2025-01-01", voice: "B1" })
    await expect(
      t.db
        .insert(directMembership)
        .values({ userId, groupId: sectionId, startDate: "2025-06-01", endDate: "2025-08-01", voice: "B1" })
        .execute()
    ).rejects.toMatchObject({ cause: { constraint: "direct_membership_overlap_excl" } })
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
          groupId: await t.groupId("KK"),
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

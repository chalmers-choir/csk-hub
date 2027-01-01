import { afterAll, expect, test } from "bun:test"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import { describeWithDatabase } from "@test/database"
import { createOrgStructureTestDatabase, expectSuccess } from "@test/org-structure"
import { associationMembership } from "@/core/db/schema/association-membership"
import { memberDetails } from "@/core/db/schema/member-details"
import {
  correctAssociationPeriod,
  deleteAssociationPeriod,
  recordAssociationPeriod,
  setAssociationStatus
} from "./association-periods"
import { getAssociationStatus, listAssociationPeriods } from "./read-models/association-periods"

const database = await createOrgStructureTestDatabase()

describeWithDatabase("membership status in CSK over time", database, (t) => {
  afterAll(() => t.drop())

  const set = (userId: string, status: AssociationStatus | null, today: string) =>
    setAssociationStatus(t.db, { userId, status, today })

  /** Oldest first, as [status, first day, first day after]. */
  async function historyOf(userId: string) {
    const periods = await listAssociationPeriods(t.db, userId)
    return periods.toReversed().map(({ status, startDate, endDate }) => [status, startDate, endDate])
  }

  async function memberSince(joinedAt: string) {
    const userId = await t.user()
    await t.db.insert(memberDetails).values({ userId, joinedAt })
    return userId
  }

  test("each change ends one status and begins the next the same day", async () => {
    const userId = await memberSince("2020-08-25")

    await set(userId, "active", "2024-09-01")
    await set(userId, "passive", "2025-01-15")
    await set(userId, "passive", "2025-02-01")
    await set(userId, "former", "2025-06-01")
    expect(await getAssociationStatus(t.db, userId)).toBe("former")
    await set(userId, null, "2025-07-01")

    expect(await getAssociationStatus(t.db, userId)).toBeNull()
    expect(await historyOf(userId)).toEqual([
      ["active", "2020-08-25", "2025-01-15"],
      ["passive", "2025-01-15", "2025-06-01"],
      ["former", "2025-06-01", "2025-07-01"]
    ])
  })

  test("only a first Active status reaches back to when they joined, and never ahead", async () => {
    const passive = await memberSince("2020-08-25")
    await set(passive, "passive", "2024-09-01")
    await set(passive, "active", "2025-01-15")
    const planned = await memberSince("2030-08-25")
    await set(planned, "active", "2024-09-01")

    expect(await historyOf(passive)).toEqual([
      ["passive", "2024-09-01", "2025-01-15"],
      ["active", "2025-01-15", null]
    ])
    expect(await historyOf(planned)).toEqual([["active", "2024-09-01", null]])
  })

  test("a status changed back the same day leaves no trace", async () => {
    const userId = await memberSince("2020-08-25")
    await set(userId, "active", "2024-09-01")

    await set(userId, "former", "2025-01-15")
    await set(userId, "passive", "2025-01-15")
    await set(userId, "active", "2025-01-15")

    expect(await historyOf(userId)).toEqual([["active", "2020-08-25", null]])
  })

  test("an earlier period is recorded, corrected and deleted, without overlapping another", async () => {
    const userId = await t.user()
    await t.db.insert(associationMembership).values({ userId, status: "active", startDate: "2022-01-01" })
    const earlier = { userId, status: "passive", startDate: "2020-01-01", endDate: "2021-01-01" } as const

    expectSuccess(await recordAssociationPeriod(t.db, earlier))
    expect(await recordAssociationPeriod(t.db, { ...earlier, endDate: "2020-02-01" })).toEqual({
      success: false,
      error: "period-conflict"
    })
    const [, recorded] = await listAssociationPeriods(t.db, userId)
    const periodId = recorded?.id ?? ""
    const corrected = { periodId, status: "active", startDate: "2020-01-01" } as const
    expect(await correctAssociationPeriod(t.db, { ...corrected, endDate: "2022-01-02" })).toMatchObject({
      error: "period-conflict"
    })
    expectSuccess(await correctAssociationPeriod(t.db, { ...corrected, endDate: "2022-01-01" }))
    expect(await historyOf(userId)).toEqual([
      ["active", "2020-01-01", "2022-01-01"],
      ["active", "2022-01-01", null]
    ])

    expectSuccess(await deleteAssociationPeriod(t.db, { periodId }))
    expect(await historyOf(userId)).toEqual([["active", "2022-01-01", null]])
    expect(await deleteAssociationPeriod(t.db, { periodId })).toMatchObject({ error: "association-period-not-found" })
  })

  test("correcting history never changes the status today", async () => {
    const today = stockholmToday()
    const tomorrow = addDays(today, 1)
    const userId = await t.user()
    await t.db.insert(associationMembership).values([
      { userId, status: "passive", startDate: "2020-01-01", endDate: "2021-01-01" },
      { userId, status: "active", startDate: "2022-01-01", endDate: null }
    ])
    const [current = "", earlier = ""] = (await listAssociationPeriods(t.db, userId)).map(({ id }) => id)
    const active = { periodId: current, status: "active", startDate: "2021-06-01", endDate: null } as const

    const refused = await Promise.all([
      correctAssociationPeriod(t.db, { ...active, status: "former" }),
      correctAssociationPeriod(t.db, { ...active, endDate: "2023-01-01" }),
      correctAssociationPeriod(t.db, { ...active, startDate: tomorrow }),
      correctAssociationPeriod(t.db, { ...active, periodId: earlier }),
      deleteAssociationPeriod(t.db, { periodId: current }),
      recordAssociationPeriod(t.db, { userId, status: "former", startDate: "2023-01-01", endDate: tomorrow })
    ])
    for (const result of refused) expect(result).toEqual({ success: false, error: "association-status-changed" })

    expectSuccess(await correctAssociationPeriod(t.db, active))
    expect(await historyOf(userId)).toEqual([
      ["passive", "2020-01-01", "2021-01-01"],
      ["active", "2021-06-01", null]
    ])
  })
})

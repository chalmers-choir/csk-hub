import { afterAll, expect, test } from "bun:test"
import {
  changeAssociationStatus,
  correctAssociationPeriod,
  deleteAssociationPeriod,
  getMemberHistory,
  recordAssociationPeriod
} from "@csk-hub/api-client"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { createApiHarness } from "@test/api"
import { createTestDatabase, describeWithDatabase } from "@test/database"

const database = await createTestDatabase()

describeWithDatabase("Membership status in a member's history over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  test("an Admin fills in earlier periods with inclusive dates, and every member reads them", async () => {
    const admin = h.client((await h.signedIn({ role: "admin" })).cookie)
    const reader = h.client((await h.signedIn()).cookie)
    const { id: userId } = await h.createMember()
    await changeAssociationStatus({ client: admin, path: { userId }, body: { status: "passive" } })
    const earlier = { status: "active", startDate: "2020-01-01", lastDay: "2020-12-31" } as const

    const recorded = await recordAssociationPeriod({ client: admin, path: { userId }, body: earlier })
    expect(recorded.response?.status).toBe(204)
    const history = await getMemberHistory({ client: reader, path: { memberId: userId } })
    expect(history.data?.associationPeriods).toMatchObject([
      { status: "passive", startDate: stockholmToday(), endDate: null },
      { status: "active", startDate: "2020-01-01", endDate: "2021-01-01" }
    ])

    const [current, past] = history.data?.associationPeriods ?? []
    const periodId = past?.id ?? ""
    const corrected = await correctAssociationPeriod({
      client: admin,
      path: { periodId },
      body: { ...earlier, lastDay: "2021-05-31" }
    })
    expect(corrected.response?.status).toBe(204)
    const refused = await deleteAssociationPeriod({ client: admin, path: { periodId: current?.id ?? "" } })
    expect(refused.response?.status).toBe(409)
    expect(refused.error).toEqual({ code: "ASSOCIATION_STATUS_CHANGED" })
    expect((await deleteAssociationPeriod({ client: admin, path: { periodId } })).response?.status).toBe(204)
    expect(
      (await getMemberHistory({ client: reader, path: { memberId: userId } })).data?.associationPeriods
    ).toHaveLength(1)
  })

  test("only an Admin changes them", async () => {
    const { member, cookie } = await h.signedIn()
    const refused = await recordAssociationPeriod({
      client: h.client(cookie),
      path: { userId: member.id },
      body: { status: "active", startDate: "2020-01-01", lastDay: "2020-12-31" }
    })
    expect(refused.response?.status).toBe(403)
  })
})

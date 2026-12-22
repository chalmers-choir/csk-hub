import { afterAll, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { createOrganisationGroup } from "../appointments"
import { createOrgStructureTestDatabase, expectSuccess } from "../test-support"

const database = await createOrgStructureTestDatabase()

describeWithDatabase("a member's history over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  test("is corrected only by those who manage the organisation", async () => {
    const { member, cookie } = await h.signedIn({ name: "Singer" })
    const response = await h.request(`/api/v1/organisation/members/${member.id}/choir-placements`, {
      method: "POST",
      cookie,
      body: { choirId: await t.groupId("KK"), startDate: "2008-08-25", voices: [] }
    })
    expect(response.status).toBe(403)
  })

  test("an Admin backfills a placement and a past Board year, then deletes a mistaken record", async () => {
    expectSuccess(await createOrganisationGroup(t.db, { type: GroupType.ParentsMeeting }))
    const { cookie } = await h.signedIn({ role: "admin", name: "Admin" })
    const userId = await t.user("Former Chair")
    const send = (method: "POST" | "DELETE", path: string, body?: unknown) =>
      h.request(`/api/v1/organisation${path}`, { method, cookie, body })
    const read = async () => {
      const response = await h.request(`/api/v1/members/${userId}/history`, { cookie })
      expect(response.status).toBe(200)
      return (await response.json()) as {
        placements: { membershipId: string; voices: { voice: string }[] }[]
        appointments: { id: string; organisationYear: number; contextLabel: { type: string } }[]
      }
    }

    const placed = await send("POST", `/members/${userId}/choir-placements`, {
      choirId: await t.groupId("KK"),
      startDate: "2008-08-25",
      lastDay: "2013-06-30",
      voices: [
        { startDate: "2008-08-25", voice: "T2" },
        { startDate: "2010-01-10", voice: "T1" }
      ]
    })
    expect(placed.status).toBe(204)
    const chaired = await send("POST", "/appointments", {
      userId,
      positionCode: PositionCode.Chair,
      organisationYear: 2011,
      startDate: "2011-07-01",
      lastDay: "2012-06-30"
    })
    expect(chaired.status).toBe(204)

    const history = await read()
    expect(history.placements).toMatchObject([{ voices: [{ voice: "T2" }, { voice: "T1" }] }])
    expect(history.appointments).toMatchObject([{ organisationYear: 2011, contextLabel: { type: GroupType.Board } }])

    const [chair] = history.appointments
    expect((await send("DELETE", `/appointments/${chair?.id}`)).status).toBe(204)
    expect((await read()).appointments).toEqual([])
  })
})

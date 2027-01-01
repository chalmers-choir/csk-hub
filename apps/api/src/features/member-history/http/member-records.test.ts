import { afterAll, expect, test } from "bun:test"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { createOrganisationGroup } from "@/features/org-structure"
import { createOrgStructureTestDatabase, expectSuccess } from "@test/org-structure"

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

  test("a plan is checked and approved by an Admin only", async () => {
    const userId = await t.user("Former Tenor")
    const entries = [{ kind: "committee", committee: GroupType.TourCommittee, year: 2010, source: "Board, §6" }]
    const path = `/api/v1/organisation/members/${userId}/history-plan`
    const { cookie: singer } = await h.signedIn({ name: "Singer" })
    for (const [url, body] of [
      [`${path}/check`, { entries }],
      [path, { revision: "any", entries }]
    ] as const)
      expect((await h.request(url, { method: "POST", cookie: singer, body })).status).toBe(403)

    const { cookie } = await h.signedIn({ role: "admin", name: "Admin" })
    const checked = await h.request(`${path}/check`, { method: "POST", cookie, body: { entries } })
    expect(checked.status).toBe(200)
    const { revision, results } = (await checked.json()) as { revision: string; results: unknown[] }
    expect(results).toEqual([{ status: "new", reason: null }])

    const approve = () => h.request(path, { method: "POST", cookie, body: { revision, entries } })
    expect((await approve()).status).toBe(204)
    const again = await approve()
    expect(again.status).toBe(409)
    expect(await again.json()).toEqual({ code: "HISTORY_CHANGED" })
  })
})

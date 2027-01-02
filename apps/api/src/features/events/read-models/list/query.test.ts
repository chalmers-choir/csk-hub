import { afterAll, beforeAll, expect, test } from "bun:test"
import { describeWithDatabase } from "@test/database"
import { createAuthorization } from "@/core/authz/authorization"
import { user } from "@/core/db/schema/auth"
import { type EventsAccess, readEvents } from "../../access"
import { decodeCalendarCursor } from "../../calendar/cursor"
import { createEvent } from "../../events"
import { createEventsTestDatabase, eventInput, expectSuccess } from "../../test-support"
import { listManagedEvents as managedPage } from "./query"

const database = await createEventsTestDatabase()

describeWithDatabase("the admin Events list", database, (t) => {
  afterAll(() => t.drop())
  const access: EventsAccess = {
    database: t.db,
    authorize: createAuthorization({ database: t.db, readSession: async () => ({ user: { id: "admin" } }) })
      .forCurrentRequest
  }
  const listManagedEvents = async (from: EventsAccess, filters: Parameters<typeof managedPage>[2]) =>
    (await readEvents(from, (tx, scope) => managedPage(tx, scope, filters))).items

  beforeAll(async () => {
    await t.db.insert(user).values({ id: "admin", name: "Admin", email: "list-admin@example.test", role: "admin" })
  })

  test("names the Organiser group and the Target groups, archived or not", async () => {
    const otherGigGroup = await t.group("gig-group")
    const organiser = await t.group("gig-group")
    const { id } = expectSuccess(
      await createEvent(t.db, {
        ...eventInput({
          organiserGroupId: organiser,
          targets: [{ groupId: organiser }, { groupId: otherGigGroup }]
        }),
        createdBy: null
      })
    )
    await t.archiveGroup(organiser)

    const rows = await listManagedEvents(access, {
      now: new Date("2026-01-01T00:00:00Z"),
      when: "upcoming",
      scope: "all"
    })
    const row = rows.find((candidate) => candidate.id === id)

    expect(row?.organiserGroup).toMatchObject({ type: "gig-group", name: expect.stringMatching(/^gig-group /) })
    expect(row?.targets.map(({ group }) => group?.type)).toEqual(["gig-group", "gig-group"])
  })

  test("leaves the Organiser group empty when the Event has none", async () => {
    const { id } = expectSuccess(await createEvent(t.db, { ...eventInput(), createdBy: null }))
    const rows = await listManagedEvents(access, {
      now: new Date("2026-01-01T00:00:00Z"),
      when: "upcoming",
      scope: "all"
    })
    expect(rows.find((candidate) => candidate.id === id)).toMatchObject({ organiserGroup: null, targets: [] })
  })

  test("lists past Events in pages, the latest first and none twice", async () => {
    const created: string[] = []
    for (let day = 1; day <= 32; day++) {
      const date = `2020-01-${String(Math.min(day, 31)).padStart(2, "0")}`
      const { id } = expectSuccess(
        await createEvent(t.db, {
          ...eventInput({
            schedule: { allDay: false, startsAt: new Date(`${date}T18:00Z`), endsAt: new Date(`${date}T20:00Z`) }
          }),
          createdBy: null
        })
      )
      created.push(id)
    }
    const page = (after: string | null) =>
      readEvents(access, (tx, scope) =>
        managedPage(tx, scope, {
          now: new Date("2020-02-01"),
          when: "past",
          scope: "all",
          after: after ? decodeCalendarCursor(after) : null
        })
      )

    const first = await page(null)
    const second = await page(first.nextCursor)
    expect(first.items).toHaveLength(30)
    expect(second.nextCursor).toBeNull()
    const listed = [...first.items, ...second.items]
    expect(new Set(listed.map(({ id }) => id))).toEqual(new Set(created))
    const starts = listed.map(({ startsAt }) => startsAt.getTime())
    expect(starts).toEqual(starts.toSorted((a, b) => b - a))
  })
})

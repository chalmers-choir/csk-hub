import { afterAll, beforeAll, expect, test } from "bun:test"
import { describeWithDatabase } from "@test/database"
import { createAuthorization } from "@/core/authz/authorization"
import { user } from "@/core/db/schema/auth"
import type { EventsAccess } from "../../access"
import { createEvent } from "../../events"
import { createEventsTestDatabase, eventInput, expectSuccess } from "../../test-support"
import { listManagedEvents } from "./query"

const database = await createEventsTestDatabase()

describeWithDatabase("the admin Events list", database, (t) => {
  afterAll(() => t.drop())
  const access: EventsAccess = {
    database: t.db,
    authorize: createAuthorization({ database: t.db, readSession: async () => ({ user: { id: "admin" } }) })
      .forCurrentRequest
  }
  beforeAll(async () => {
    await t.db.insert(user).values({ id: "admin", name: "Admin", email: "list-admin@example.test", role: "admin" })
  })

  test("names the Organiser group and the Target groups, archived or not", async () => {
    const choir = await t.choir()
    const organiser = await t.group("gig-group")
    const { id } = expectSuccess(
      await createEvent(t.db, {
        ...eventInput({
          organiserGroupId: organiser,
          targets: [
            { groupId: null, voiceFamily: "S" },
            { groupId: choir, voiceFamily: "B" },
            { groupId: organiser, voiceFamily: null }
          ]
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
    expect(row?.targets.map(({ group, voiceFamily }) => [group?.type ?? null, voiceFamily] as const)).toEqual(
      expect.arrayContaining([
        [null, "S"],
        ["choir", "B"],
        ["gig-group", null]
      ])
    )
    expect(row?.targets).toHaveLength(3)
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
})

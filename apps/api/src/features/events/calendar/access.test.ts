import { afterAll, expect, test } from "bun:test"
import { describeWithDatabase } from "@test/database"
import { eq } from "drizzle-orm"
import { AuthorizationDeniedError, createAuthorization } from "@/core/authz/authorization"
import { user } from "@/core/db/schema/auth"
import { addDirectMembership, removeDirectMembership } from "@/features/org-structure"
import { setVoiceCapabilities } from "@/features/voice"
import type { EventsAccess } from "../access"
import { createEvent } from "../events"
import { changeEventStatus } from "../lifecycle"
import { createEventsTestDatabase, eventInput, expectSuccess } from "../test-support"
import { getCurrentEventPage as currentPage } from "./event-page"
import { listCurrentUpcomingEvents as currentList } from "./upcoming"
import { readEvents } from "../access"

const database = await createEventsTestDatabase()
let viewer: string | null = null

describeWithDatabase("protected Event calendar", database, (t) => {
  afterAll(t.drop)
  const access: EventsAccess = {
    database: t.db,
    authorize: createAuthorization({
      database: t.db,
      readSession: async () => (viewer ? { user: { id: viewer } } : null)
    }).forCurrentRequest
  }
  const getCurrentEventPage = (eventId: string, now: Date) => currentPage(access, { eventId, now })
  const listCurrentUpcomingEvents = (now: Date) => readEvents(access, (tx, reader) => currentList(tx, reader, { now }))

  test("fresh calendar reads agree on scheduled future departure and retained viewing from Event start", async () => {
    viewer = await t.user()
    await setVoiceCapabilities(t.db, { userId: viewer, voices: ["B1"] })
    const groupId = await t.group("gig-group")
    const joined = await addDirectMembership(t.db, { userId: viewer, groupId, voice: "B1", startDate: "2020-01-01" })
    if (!joined.success) throw new Error(joined.error)
    const stored = expectSuccess(
      await createEvent(t.db, {
        ...eventInput({
          targets: [{ groupId }],
          schedule: {
            allDay: false,
            startsAt: new Date("2026-10-01T16:00Z"),
            endsAt: new Date("2026-10-03T16:00Z")
          }
        }),
        createdBy: null
      })
    )
    expectSuccess(await changeEventStatus(t.db, { eventId: stored.id, status: "Published" }))
    const before = new Date("2026-09-30")
    expect(await getCurrentEventPage(stored.id, before)).toMatchObject({ id: stored.id })
    expect((await listCurrentUpcomingEvents(before)).events.map(({ id }) => id)).toContain(stored.id)
    expect(await removeDirectMembership(t.db, { membershipId: joined.data.id, date: "2026-10-02" })).toMatchObject({
      success: true
    })
    expect(await getCurrentEventPage(stored.id, before)).toMatchObject({ id: stored.id })
    expect((await listCurrentUpcomingEvents(before)).events.map(({ id }) => id)).toContain(stored.id)
    expect(await getCurrentEventPage(stored.id, new Date("2026-10-01T16:00Z"))).toMatchObject({ id: stored.id })
    expect((await listCurrentUpcomingEvents(new Date("2026-10-02T18:00Z"))).events.map(({ id }) => id)).toContain(
      stored.id
    )
    expect(await getCurrentEventPage(stored.id, new Date("2026-10-04"))).toMatchObject({ id: stored.id })
    await t.db.update(user).set({ banned: true }).where(eq(user.id, viewer))
    await expect(getCurrentEventPage(stored.id, before)).rejects.toBeInstanceOf(AuthorizationDeniedError)
    await expect(listCurrentUpcomingEvents(before)).rejects.toBeInstanceOf(AuthorizationDeniedError)
    viewer = null
    await expect(getCurrentEventPage(stored.id, before)).rejects.toBeInstanceOf(AuthorizationDeniedError)
  })
})

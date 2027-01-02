import { mentionLink } from "@csk-hub/shared/features/references"
import { resolveReferences } from "@/features/references"
import { activityDelivery } from "@/core/db/schema/activity"
import { getEnv } from "@/core/config/env"
import { afterAll, describe, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import { event, eventAttendance, eventRegistration, eventResponse } from "@/core/db/schema/events"
import { createEvent } from "./events"
import { changeEventStatus, deleteEvent, getEventDeletionImpact } from "./lifecycle"
import { createEventsTestDatabase, eventInput, expectSuccess } from "./test-support"

const database = await createEventsTestDatabase()

describe.skipIf(!database)("Events lifecycle", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())

  async function statusOf(id: string) {
    const [row] = await t.db.select({ status: event.status }).from(event).where(eq(event.id, id))
    return row?.status
  }

  async function newDraft(overrides: Parameters<typeof eventInput>[0] = {}) {
    return expectSuccess(await createEvent(t.db, { ...eventInput(overrides), createdBy: null })).id
  }

  test("publishes a Draft, cancels it and reinstates it", async () => {
    const id = await newDraft()
    expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Published" }))
    expect(await statusOf(id)).toBe("Published")
    expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Cancelled" }))
    expect(await statusOf(id)).toBe("Cancelled")
    expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Published" }))
    expect(await statusOf(id)).toBe("Published")
  })

  test("never returns a Published Event to Draft, nor cancels a Draft", async () => {
    const id = await newDraft()
    expect(await changeEventStatus(t.db, { eventId: id, status: "Cancelled" })).toEqual({
      success: false,
      error: "status-change-not-allowed"
    })
    expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Published" }))
    expect(await changeEventStatus(t.db, { eventId: id, status: "Draft" })).toEqual({
      success: false,
      error: "status-change-not-allowed"
    })
    expect(await changeEventStatus(t.db, { eventId: id, status: "Published" })).toEqual({
      success: false,
      error: "status-change-not-allowed"
    })
    expect(await statusOf(id)).toBe("Published")
  })

  test("refuses an Event that does not exist", async () => {
    expect(await changeEventStatus(t.db, { eventId: crypto.randomUUID(), status: "Published" })).toEqual({
      success: false,
      error: "event-not-found"
    })
    expect(await deleteEvent(t.db, crypto.randomUUID())).toEqual({ success: false, error: "event-not-found" })
    expect(await getEventDeletionImpact(t.db, crypto.randomUUID())).toBeNull()
  })

  test("counts what a delete removes, then deletes it all, in any status", async () => {
    // Nothing in this module records Responses, Registrations or Attendance, so they are written directly.
    const responded = await newDraft({ participationMode: "ResponseRequired" })
    const registered = await newDraft({ type: "Social" })
    for (const id of [responded, registered])
      expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Published" }))
    const [lucas, maja] = [await t.user("Lucas"), await t.user("Maja")]
    await t.db.insert(eventResponse).values([
      { eventId: responded, userId: lucas, answer: "Yes" },
      { eventId: responded, userId: maja, answer: "Maybe" }
    ])
    await t.db.insert(eventAttendance).values({ eventId: responded, userId: lucas, status: "Present" })
    await t.db.insert(eventRegistration).values({ eventId: registered, userId: maja, status: "Registered" })
    expectSuccess(await changeEventStatus(t.db, { eventId: responded, status: "Cancelled" }))

    expect(await getEventDeletionImpact(t.db, responded)).toEqual({ responses: 2, registrations: 0, attendance: 1 })
    expect(await getEventDeletionImpact(t.db, registered)).toEqual({ responses: 0, registrations: 1, attendance: 0 })

    expectSuccess(await deleteEvent(t.db, responded))
    expect(await statusOf(responded)).toBeUndefined()
    expect(await t.db.select().from(eventResponse).where(eq(eventResponse.eventId, responded))).toEqual([])
    expect(await t.db.select().from(eventAttendance).where(eq(eventAttendance.eventId, responded))).toEqual([])

    const draft = await newDraft()
    expect(await getEventDeletionImpact(t.db, draft)).toEqual({ responses: 0, registrations: 0, attendance: 0 })
    expectSuccess(await deleteEvent(t.db, draft))
  })

  test("mentions wait for publication and a linked Event follows status changes and deletion", async () => {
    const actorId = await t.user()
    const reader = await t.user()
    const env = getEnv()
    const previous = env.REDIS_URL
    env.REDIS_URL = "redis://localhost:6379"
    try {
      const description = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [reader, actorId].map((id) => ({
              type: "text",
              text: "@",
              marks: [{ type: "link", attrs: { href: mentionLink(id) } }]
            }))
          }
        ]
      }
      const eventId = await newDraft({ description })
      const cards = async () =>
        (await resolveReferences(t.db, reader, { events: [eventId], posts: [], members: [] })).events
      const notices = async () =>
        (
          await t.db
            .select()
            .from(activityDelivery)
            .where(eq(activityDelivery.href, "/events/" + eventId))
        ).map((d) => d.userId)
      expect(await notices()).toEqual([])
      expect(await cards()).toEqual([])
      expectSuccess(await changeEventStatus(t.db, { eventId, status: "Published", actorId }))
      expect(await notices()).toEqual([reader])
      expect(await cards()).toMatchObject([{ id: eventId, status: "Published", type: "Meeting" }])
      expectSuccess(await changeEventStatus(t.db, { eventId, status: "Cancelled", actorId }))
      expect(await cards()).toMatchObject([{ id: eventId, status: "Cancelled" }])
      expectSuccess(await changeEventStatus(t.db, { eventId, status: "Published", actorId }))
      expect(await notices()).toEqual([reader])
      expectSuccess(await deleteEvent(t.db, eventId))
      expect(await cards()).toEqual([])
    } finally {
      env.REDIS_URL = previous
    }
  })
})

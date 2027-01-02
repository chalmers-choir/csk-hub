import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import { NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"
import { eq, isNotNull } from "drizzle-orm"
import { createAuthorization } from "@/core/authz/authorization"
import { getEnv } from "@/core/config/env"
import { activityDelivery } from "@/core/db/schema/activity"
import { user } from "@/core/db/schema/auth"
import { event } from "@/core/db/schema/events"
import { resolveReferences } from "@/features/references"
import { describeWithDatabase } from "@test/database"
import { mentioning } from "@test/mentions"
import { createEvent, updateEvent } from "./events"
import { changeEventStatus, deleteEvent } from "./lifecycle"
import { publishRehearsalDrafts } from "./rehearsal-schedule"
import { createRehearsalSeries } from "./rehearsal-series"
import { createEventsTestDatabase, eventInput, expectSuccess } from "./test-support"

const database = await createEventsTestDatabase()
const env = getEnv()

describeWithDatabase("mentions in an Event", database, (t) => {
  afterAll(() => t.drop())

  let manager: string, singer: string, outsider: string, choir: string

  beforeAll(async () => {
    manager = await t.user("Manager")
    singer = await t.user("Singer")
    outsider = await t.user("Outsider")
    await t.db.update(user).set({ role: "admin" }).where(eq(user.id, manager))
    choir = await t.choir()
    await t.member(singer, choir)
  })

  // Deliveries are only queued when Redis is configured. Nothing here sends them, so none needs to run.
  const redisUrl = env.REDIS_URL
  beforeEach(() => {
    env.REDIS_URL = "redis://localhost:6379"
  })
  afterEach(async () => {
    env.REDIS_URL = redisUrl
    await t.db.delete(activityDelivery)
  })

  const forChoir = (...mentioned: string[]) =>
    eventInput({ targets: [{ groupId: choir }], visibility: NOBODY_ELSE, description: mentioning(...mentioned) })

  async function newDraft(...mentioned: string[]) {
    return expectSuccess(await createEvent(t.db, { ...forChoir(...mentioned), createdBy: manager })).id
  }

  async function takeNotices() {
    const notices = await t.db.delete(activityDelivery).where(isNotNull(activityDelivery.body)).returning()
    return notices.map(({ userId, title, href }) => ({ userId, title, href }))
  }

  test("wait for publication and reach those who can see it, except whoever published it", async () => {
    const eventId = await newDraft(singer, outsider, manager)
    expect(await takeNotices()).toEqual([])

    expectSuccess(await changeEventStatus(t.db, { eventId, status: "Published", actorId: manager }))
    expect(await takeNotices()).toEqual([{ userId: singer, title: "Styrelsemöte", href: `/events/${eventId}` }])

    for (const status of ["Cancelled", "Published"] as const)
      expectSuccess(await changeEventStatus(t.db, { eventId, status, actorId: manager }))
    expect(await takeNotices()).toEqual([])
  })

  test("an edit notifies only the newly mentioned", async () => {
    const eventId = await newDraft()
    expectSuccess(await changeEventStatus(t.db, { eventId, status: "Published", actorId: manager }))

    const edit = { ...forChoir(singer, outsider), eventId, actorId: manager }
    expectSuccess(await updateEvent(t.db, edit))
    expect((await takeNotices()).map(({ userId }) => userId)).toEqual([singer])
    expectSuccess(await updateEvent(t.db, edit))
    expect(await takeNotices()).toEqual([])
  })

  test("someone mentioned in several Rehearsals published together gets one notice", async () => {
    const { forCurrentRequest: authorize } = createAuthorization({
      database: t.db,
      readSession: async () => ({ user: { id: manager } })
    })
    const today = stockholmToday()
    const series = {
      name: "Autumn",
      choirGroupId: choir,
      title: "Rehearsal",
      dates: [addDays(today, 7), addDays(today, 14)],
      startTime: "18:00",
      endTime: "20:00",
      createdBy: manager
    }
    expectSuccess(await createRehearsalSeries(t.db, series))
    const drafts = await t.db
      .update(event)
      .set({ description: mentioning(singer) })
      .where(eq(event.title, series.title))
      .returning({ id: event.id })
    expect(drafts).toHaveLength(2)

    const ids = drafts.map(({ id }) => id)
    expectSuccess(await publishRehearsalDrafts({ database: t.db, authorize }, ids))
    expect((await takeNotices()).map(({ userId }) => userId)).toEqual([singer])
  })

  test("a reference follows the Event's status and shows nothing to those who cannot see it", async () => {
    const eventId = await newDraft()
    const seenBy = async (userId: string) =>
      (await resolveReferences(t.db, userId, { events: [eventId], posts: [], members: [] })).events

    expect(await seenBy(singer)).toEqual([])
    expectSuccess(await changeEventStatus(t.db, { eventId, status: "Published" }))
    expect(await seenBy(singer)).toMatchObject([{ id: eventId, type: "Meeting", status: "Published" }])
    expect(await seenBy(outsider)).toEqual([])
    expectSuccess(await changeEventStatus(t.db, { eventId, status: "Cancelled" }))
    expect(await seenBy(singer)).toMatchObject([{ status: "Cancelled" }])
    expectSuccess(await deleteEvent(t.db, eventId))
    expect(await seenBy(singer)).toEqual([])
  })
})

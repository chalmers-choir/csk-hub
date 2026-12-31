import { afterAll, expect, test } from "bun:test"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { addDays, stockholmDate } from "@csk-hub/shared/features/events/model"
import { createApiHarness } from "@test/api"
import { describeWithDatabase } from "@test/database"
import { eq, inArray } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import { activityDelivery } from "@/core/db/schema/activity"
import { event } from "@/core/db/schema/events"
import { directMembership, positionAppointment } from "@/core/db/schema/org-structure"
import { changeEventStatus, createEvent, type EventInput } from ".."
import { createEventsTestDatabase, expectSuccess, uniqueName } from "../test-support"

const env = getEnv()

const database = await createEventsTestDatabase()

const today = stockholmDate(new Date())
// A whole week ahead, so every weekday has a date in range.
const firstDay = addDays(today, 7)
const lastDay = addDays(today, 27)
const inAWeek = `${firstDay}T18:00`

describeWithDatabase("Events over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const h = createApiHarness(t)

  async function json(response: Response) {
    return (await response.json()) as Record<string, unknown> & { code?: string }
  }
  async function joining(userId: string, groupId: string) {
    await t.db.insert(directMembership).values({ userId, groupId, startDate: "2020-01-01" })
  }
  // There is one Board group a year, and one Chair in it, so the suite shares its Board member.
  let chair: Awaited<ReturnType<typeof h.signedIn>> | undefined
  async function boardMember() {
    if (!chair) {
      chair = await h.signedIn({ name: "Board member" })
      await t.representative(chair.member.id, await t.group("board"))
    }
    return chair
  }
  /** An Event straight through the module, Published unless asked otherwise. */
  async function stored(input: Partial<EventInput> & { seriesId?: string; createdBy?: string } = {}, publish = true) {
    const starts = new Date(Date.now() + 7 * 24 * 3600_000)
    const created = expectSuccess(
      await createEvent(t.db, {
        type: "Meeting",
        title: uniqueName("Meeting"),
        schedule: { allDay: false, startsAt: starts, endsAt: new Date(starts.getTime() + 2 * 3600_000) },
        createdBy: null,
        ...input
      })
    )
    if (publish) expectSuccess(await changeEventStatus(t.db, { eventId: created.id, status: "Published" }))
    return created.id
  }
  /** The Event form's request body, as the web app's `eventBody` sends it. */
  function form(overrides: Record<string, unknown> = {}) {
    return {
      type: "Meeting",
      title: uniqueName("Planning"),
      description: null,
      schedule: { allDay: false, startsAt: inAWeek, endsAt: `${firstDay}T20:00` },
      participationMode: "None",
      rehearsal: {},
      gig: {},
      social: {},
      targets: [],
      details: [],
      ...overrides
    }
  }

  test("calendar changes enqueue content-free refreshes for affected readers after authorization", async () => {
    const organiserGroupId = await t.group("gig-group")
    const originalChoir = await t.choir()
    const newChoir = await t.choir()
    const organiser = await h.signedIn()
    const admin = await h.createMember({ role: "admin" })
    const originalReader = await h.createMember()
    const newReader = await h.createMember()
    const inactiveReader = await h.createMember()
    const outsider = await h.signedIn()
    await t.representative(organiser.member.id, organiserGroupId)
    await joining(originalReader.id, originalChoir)
    await joining(newReader.id, newChoir)
    await joining(inactiveReader.id, originalChoir)
    await h.setAccount(inactiveReader.id, { banned: true })

    const eventId = await stored(
      {
        organiserGroupId,
        targets: [{ groupId: originalChoir, voiceFamily: null }]
      },
      false
    )
    const path = `/api/v1/events/${eventId}`
    const managers = [admin.id, organiser.member.id]

    async function expectRefreshes(readers: string[]) {
      const deliveries = await t.db.select().from(activityDelivery)
      expect(deliveries.map(({ userId }) => userId).sort()).toEqual(readers.sort())
      for (const { change, href, body, pushAfter } of deliveries) {
        expect(change).toEqual({ kind: "events.changed" })
        expect([href, body, pushAfter]).toEqual([null, null, null])
      }
      await t.db.delete(activityDelivery)
    }

    const redisUrl = env.REDIS_URL
    // The harness records the scheduler call and leaves the durable outbox intact.
    env.REDIS_URL = "redis://localhost:6379"
    const scheduled = h.delivery.scheduled
    try {
      const rejected = await h.request(`${path}/status`, { cookie: outsider.cookie, body: { status: "Published" } })
      expect(rejected.status).toBe(403)
      await expectRefreshes([])
      expect(h.delivery.scheduled).toBe(scheduled)

      const published = await h.request(`${path}/status`, { cookie: organiser.cookie, body: { status: "Published" } })
      expect(published.status).toBe(204)
      await expectRefreshes([...managers, originalReader.id])

      const updated = await h.request(path, {
        method: "PUT",
        cookie: organiser.cookie,
        body: form({ organiserGroupId, targets: [{ groupId: newChoir }] })
      })
      expect(updated.status).toBe(204)
      await expectRefreshes([...managers, originalReader.id, newReader.id])

      const deleted = await h.request(path, { method: "DELETE", cookie: organiser.cookie })
      expect(deleted.status).toBe(204)
      await expectRefreshes([...managers, newReader.id])
      expect(h.delivery.scheduled).toBe(scheduled + 3)
    } finally {
      env.REDIS_URL = redisUrl
      await t.db.delete(activityDelivery)
    }
  })

  test("an Event reaches its Audience's calendar and page, and stays hidden from everyone else", async () => {
    const choir = await t.choir()
    const singer = await h.signedIn()
    await joining(singer.member.id, choir)
    const outsider = await h.signedIn()
    const published = await stored({ targets: [{ groupId: choir, voiceFamily: null }] })
    const draft = await stored({ targets: [{ groupId: choir, voiceFamily: null }] }, false)

    const calendar = await h.request("/api/v1/events", { cookie: singer.cookie })
    expect(calendar.status).toBe(200)
    const { items, permissions } = (await calendar.json()) as {
      items: { id: string; status: string }[]
      permissions: Record<string, boolean>
    }
    expect(items.map(({ id }) => id)).toContain(published)
    expect(items.map(({ id }) => id)).not.toContain(draft)
    expect(permissions).toEqual({ create: false, administer: false, scheduleRehearsals: false })

    const page = await h.request(`/api/v1/events/${published}`, { cookie: singer.cookie })
    expect(page.status).toBe(200)
    expect(await json(page)).toMatchObject({
      id: published,
      status: "Published",
      targets: [{ group: { type: "choir" }, voiceFamily: null }],
      permissions: { manage: false, respond: false }
    })

    const outside = await h.request("/api/v1/events", { cookie: outsider.cookie })
    expect(((await outside.json()) as { items: { id: string }[] }).items.map(({ id }) => id)).not.toContain(published)
    for (const id of [published, draft, crypto.randomUUID(), "not-an-id"]) {
      const hidden = await h.request(`/api/v1/events/${id}`, { cookie: outsider.cookie })
      expect(hidden.status).toBe(404)
      expect(await json(hidden)).toEqual({ code: "NOT_FOUND" })
    }
    expect((await h.request(`/api/v1/events/${draft}`, { cookie: singer.cookie })).status).toBe(404)
    expect((await h.request("/api/v1/events")).status).toBe(401)
  })

  test("Admin visibility does not confer audience membership or RSVP eligibility", async () => {
    const choir = await t.choir()
    const otherChoir = await t.choir()
    const admin = await h.signedIn({ role: "admin" })
    await joining(admin.member.id, otherChoir)
    const targeted = await stored({
      type: "Gig",
      participationMode: "ResponseRequired",
      targets: [{ groupId: choir, voiceFamily: null }]
    })
    const ownChoir = await stored({
      type: "Gig",
      participationMode: "ResponseRequired",
      targets: [{ groupId: otherChoir, voiceFamily: null }]
    })
    const everyone = await stored({ type: "Gig", participationMode: "ResponseRequired" })
    const personal = (await json(await h.request("/api/v1/events", { cookie: admin.cookie }))).items as { id: string }[]
    expect(personal.map(({ id }) => id)).not.toContain(targeted)
    expect(personal.map(({ id }) => id)).toEqual(expect.arrayContaining([ownChoir, everyone]))
    const outsider = await h.signedIn()
    expect((await h.request("/api/v1/events?scope=all", { cookie: outsider.cookie })).status).toBe(403)
    const calendar = (await json(await h.request("/api/v1/events?scope=all", { cookie: admin.cookie }))).items as {
      id: string
      response: unknown
    }[]
    expect(calendar.find(({ id }) => id === targeted)).toMatchObject({ inAudience: false, response: null })
    for (const id of [ownChoir, everyone]) {
      expect(calendar.find((item) => item.id === id)).toMatchObject({ inAudience: true, response: { answer: null } })
      expect(await json(await h.request(`/api/v1/events/${id}`, { cookie: admin.cookie }))).toMatchObject({
        permissions: { manage: true, respond: true }
      })
    }
    expect(await json(await h.request(`/api/v1/events/${targeted}`, { cookie: admin.cookie }))).toMatchObject({
      permissions: { manage: true, respond: false, viewResponses: true },
      responses: { own: null }
    })
    const respond = (eventId: string) =>
      h.request(`/api/v1/events/${eventId}/response`, { cookie: admin.cookie, body: { answer: "Yes" } })
    const denied = await respond(targeted)
    expect(denied.status).toBe(409)
    expect(await json(denied)).toEqual({ code: "NOT_IN_AUDIENCE" })
    expect((await respond(ownChoir)).status).toBe(200)
  })

  test("attendance reveals only Yes names to members, answers to managers and private reasons to Admins", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const reason = await h.request("/api/v1/events/absence-reasons", {
      cookie: admin.cookie,
      body: { label: uniqueName("Sick") }
    })
    expect(reason.status).toBe(201)
    const { id: reasonId } = (await reason.json()) as { id: string }

    const choir = await t.choir()
    const singer = await h.signedIn({ name: "Ada Singer" })
    const other = await h.signedIn({ name: "Bo Singer" })
    await joining(singer.member.id, choir)
    await joining(other.member.id, choir)
    const eventId = await stored({
      type: "Gig",
      participationMode: "ResponseRequiredStrict",
      targets: [{ groupId: choir, voiceFamily: null }]
    })

    const page = await json(await h.request(`/api/v1/events/${eventId}`, { cookie: singer.cookie }))
    expect(page).toMatchObject({
      permissions: { manage: false, respond: true },
      responses: { mode: "ResponseRequiredStrict", own: null, summary: { attending: [] } }
    })
    expect((page.responses as { reasons: { id: string }[] }).reasons.map(({ id }) => id)).toContain(reasonId)

    const withoutReason = await h.request(`/api/v1/events/${eventId}/response`, {
      cookie: singer.cookie,
      body: { answer: "No" }
    })
    expect(withoutReason.status).toBe(409)
    expect(await json(withoutReason)).toEqual({ code: "ABSENCE_REASON_REQUIRED" })
    const maybe = await h.request(`/api/v1/events/${eventId}/response`, {
      cookie: singer.cookie,
      body: { answer: "Maybe" }
    })
    expect(await json(maybe)).toEqual({ code: "MAYBE_NOT_ALLOWED" })

    const answered = await h.request(`/api/v1/events/${eventId}/response`, {
      cookie: singer.cookie,
      body: { answer: "No", absenceReasonId: reasonId, comment: "Fever" }
    })
    expect(answered.status).toBe(200)
    expect(await json(answered)).toEqual({ late: false })

    const own = await json(await h.request(`/api/v1/events/${eventId}`, { cookie: singer.cookie }))
    expect(own.responses).toMatchObject({
      own: { answer: "No", absenceReasonId: reasonId, comment: "Fever", late: false },
      summary: { attending: [] }
    })
    const seen = JSON.stringify(await json(await h.request(`/api/v1/events/${eventId}`, { cookie: other.cookie })))
    expect(seen).not.toContain("Ada Singer")
    expect(seen).not.toContain("Fever")
    const responsePath = `/api/v1/events/${eventId}/responses`
    expect((await h.request(responsePath, { cookie: other.cookie })).status).toBe(404)
    expect((await h.request(responsePath)).status).toBe(401)
    const manager = await h.signedIn({ name: "Organiser" })
    const organiserGroupId = await t.group("gig-group")
    await t.representative(manager.member.id, organiserGroupId)
    await t.db.update(event).set({ organiserGroupId }).where(eq(event.id, eventId))
    expect(await json(await h.request(responsePath, { cookie: manager.cookie }))).toMatchObject({
      includesPrivateDetails: false,
      responses: [
        {
          name: "Ada Singer",
          answer: "No",
          respondedAt: expect.any(String),
          comment: null,
          absenceReasonId: null,
          reasonLabel: null,
          reasonText: null
        }
      ],
      notAnswered: expect.arrayContaining([{ name: "Bo Singer", id: other.member.id }])
    })
    expect(await json(await h.request(responsePath, { cookie: admin.cookie }))).toMatchObject({
      includesPrivateDetails: true,
      responses: [{ name: "Ada Singer", answer: "No", comment: "Fever", absenceReasonId: reasonId }]
    })
    expect(await json(await h.request(`/api/v1/events/${eventId}`, { cookie: manager.cookie }))).toMatchObject({
      permissions: { manage: true, viewResponses: true }
    })
    expect((await h.request(`/api/v1/events/${eventId}/editor`, { cookie: admin.cookie })).status).toBe(200)
    expect(
      await json(await h.request(`/api/v1/events/${eventId}/editor`, { cookie: admin.cookie }))
    ).not.toHaveProperty("responses")

    const calendar = (await (await h.request("/api/v1/events", { cookie: singer.cookie })).json()) as {
      items: { id: string; response: unknown }[]
    }
    expect(calendar.items.find(({ id }) => id === eventId)?.response).toEqual({ answer: "No", respondBy: null })
    expect(
      (await h.request(`/api/v1/events/${eventId}/response`, { cookie: other.cookie, body: { answer: "Yes" } })).status
    ).toBe(200)
    expect(await json(await h.request(`/api/v1/events/${eventId}`, { cookie: singer.cookie }))).toMatchObject({
      responses: { summary: { attending: [{ name: "Bo Singer", voice: null }] } }
    })
  })

  test("the rehearsal audience sees attending voices on the event date; detailed responses remain protected", async () => {
    const choir = await t.choir()
    const otherChoir = await t.choir()
    const section = await t.group("section", choir)
    const otherSection = await t.group("section", otherChoir)
    const admin = await h.signedIn({ role: "admin" })
    const singer = await h.signedIn({ name: "Rehearsal singer" })
    const waiting = await h.signedIn({ name: "Unanswered singer" })
    const unassigned = await h.signedIn({ name: "Unassigned singer" })
    await joining(singer.member.id, choir)
    await joining(singer.member.id, otherChoir)
    await joining(waiting.member.id, choir)
    await joining(unassigned.member.id, choir)
    await t.db.insert(directMembership).values([
      { userId: singer.member.id, groupId: section, voice: "B1", startDate: "2020-01-01", endDate: firstDay },
      { userId: singer.member.id, groupId: section, voice: "B2", startDate: firstDay },
      { userId: singer.member.id, groupId: otherSection, voice: "B1", startDate: "2020-01-01" },
      { userId: waiting.member.id, groupId: section, voice: "B1", startDate: "2020-01-01" }
    ])
    const rehearsal = await stored({
      type: "Rehearsal",
      participationMode: "ResponseRequired",
      targets: [{ groupId: choir, voiceFamily: null }]
    })
    expect(
      (await h.request(`/api/v1/events/${rehearsal}/response`, { cookie: singer.cookie, body: { answer: "Yes" } }))
        .status
    ).toBe(200)
    expect(
      (await h.request(`/api/v1/events/${rehearsal}/response`, { cookie: unassigned.cookie, body: { answer: "Yes" } }))
        .status
    ).toBe(200)
    const page = await json(await h.request(`/api/v1/events/${rehearsal}`, { cookie: waiting.cookie }))
    expect(page).toMatchObject({
      responses: {
        summary: {
          groupByVoice: true,
          attending: [
            { name: "Rehearsal singer", voice: "B2" },
            { name: "Unassigned singer", voice: null }
          ]
        }
      }
    })
    expect(JSON.stringify(page.responses)).not.toContain("Unanswered singer")
    const view = await json(await h.request(`/api/v1/events/${rehearsal}/responses`, { cookie: admin.cookie }))
    expect(view).toMatchObject({
      responses: expect.arrayContaining([
        {
          userId: singer.member.id,
          name: "Rehearsal singer",
          answer: "Yes",
          respondedAt: expect.any(String),
          comment: null,
          absenceReasonId: null,
          reasonLabel: null,
          reasonText: null,
          late: false
        }
      ]),
      notAnswered: expect.arrayContaining([{ id: waiting.member.id, name: "Unanswered singer" }])
    })
    expect(view).not.toHaveProperty("groupByVoice")
    expect((await h.request(`/api/v1/events/${rehearsal}/responses`, { cookie: singer.cookie })).status).toBe(404)
    const gig = await stored({
      type: "Gig",
      participationMode: "ResponseRequired",
      targets: [{ groupId: choir, voiceFamily: null }]
    })
    expect(await json(await h.request(`/api/v1/events/${gig}`, { cookie: admin.cookie }))).toMatchObject({
      responses: { summary: { groupByVoice: false, attending: [] } }
    })
  })

  test("a Response is refused outside the Audience, on an Event that takes none, and once it has started", async () => {
    const choir = await t.choir()
    const singer = await h.signedIn()
    await joining(singer.member.id, choir)
    const outsider = await h.signedIn()
    const targets = [{ groupId: choir, voiceFamily: null }]
    const open = await stored({ type: "Gig", participationMode: "ResponseRequired", targets })
    const closed = await stored({ type: "Meeting", participationMode: "None", targets })
    const cancelled = await stored({ type: "Gig", participationMode: "ResponseRequired", targets })
    expectSuccess(await changeEventStatus(t.db, { eventId: cancelled, status: "Cancelled" }))
    const started = await stored({ type: "Gig", participationMode: "ResponseRequired", targets })
    await t.db
      .update(event)
      .set({ startsAt: new Date(Date.now() - 3600_000) })
      .where(eq(event.id, started))

    const respond = (cookie: string, eventId: string) =>
      h.request(`/api/v1/events/${eventId}/response`, { cookie, body: { answer: "Yes" } })
    expect(await json(await respond(outsider.cookie, open))).toEqual({ code: "NOT_IN_AUDIENCE" })
    expect(await json(await respond(singer.cookie, closed))).toEqual({ code: "RESPONSES_CLOSED" })
    expect(await json(await respond(singer.cookie, cancelled))).toEqual({ code: "RESPONSES_CLOSED" })
    expect(await json(await respond(singer.cookie, started))).toEqual({ code: "EVENT_STARTED" })
    expect((await respond(singer.cookie, open)).status).toBe(200)
    const malformed = await h.request(`/api/v1/events/${open}/response`, {
      cookie: singer.cookie,
      body: { answer: "Perhaps" }
    })
    expect(malformed.status).toBe(400)
    expect(await json(malformed)).toMatchObject({ code: "VALIDATION_FAILED" })
  })

  test("Admin Mine includes personally created and actually delegated events; All requires Admin", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const other = await h.signedIn()
    const ownGroup = await t.group("gig-group")
    const unrelated = await t.group("gig-group")
    await t.representative(admin.member.id, ownGroup)
    const mine = await stored({ createdBy: admin.member.id }, false)
    const createdByAdminForOtherGroup = await stored({ createdBy: admin.member.id, organiserGroupId: unrelated }, false)
    const delegated = await stored({ createdBy: other.member.id, organiserGroupId: ownGroup })
    const foreign = await stored({ createdBy: other.member.id, organiserGroupId: unrelated })
    const unassigned = await stored({ createdBy: other.member.id })
    const managedPath = "/api/v1/events/managed"
    for (const path of [managedPath, `${managedPath}?scope=mine`]) {
      const response = await h.request(path, { cookie: admin.cookie })
      expect(response.status).toBe(200)
      const ids = ((await json(response)).items as { id: string }[]).map(({ id }) => id)
      expect(ids).toEqual(expect.arrayContaining([mine, delegated, createdByAdminForOtherGroup]))
      expect(ids).not.toContain(foreign)
      expect(ids).not.toContain(unassigned)
    }
    const all = await json(await h.request(`${managedPath}?scope=all`, { cookie: admin.cookie }))
    expect((all.items as { id: string }[]).map(({ id }) => id)).toEqual(
      expect.arrayContaining([mine, delegated, createdByAdminForOtherGroup, foreign, unassigned])
    )
    expect((await h.request(`${managedPath}?scope=all`, { cookie: other.cookie })).status).toBe(403)
    expect((await h.request(`${managedPath}?scope=invalid`, { cookie: admin.cookie })).status).toBe(400)
  })

  test("the editor returns a selected voice family or an empty string for an unrestricted target", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const choir = await t.choir()
    const id = await stored(
      {
        targets: [
          { groupId: choir, voiceFamily: null },
          { groupId: null, voiceFamily: "B" }
        ]
      },
      false
    )
    const editor = await h.request(`/api/v1/events/${id}/editor`, { cookie: admin.cookie })
    expect(editor.status).toBe(200)
    expect(await json(editor)).toMatchObject({
      values: {
        targets: expect.arrayContaining([
          { groupId: choir, voiceFamily: "" },
          { groupId: "", voiceFamily: "B" }
        ])
      }
    })
  })

  test("an organiser manages only the Events of the Groups they organise for; an Admin manages every Event", async () => {
    const organiser = await h.signedIn()
    const gigGroup = await t.group("gig-group")
    const otherGroup = await t.group("gig-group")
    await t.representative(organiser.member.id, gigGroup)
    const member = await h.signedIn()
    const admin = await h.signedIn({ role: "admin" })
    const foreign = await stored({ organiserGroupId: otherGroup })

    expect((await h.request("/api/v1/events/form-options", { cookie: member.cookie })).status).toBe(403)
    const options = await json(await h.request("/api/v1/events/form-options", { cookie: organiser.cookie }))
    expect(options.organiserGroupIds).toEqual([gigGroup])
    expect((options.users as { email: unknown }[]).every((entry) => entry.email === null)).toBe(true)

    const denied = await h.request("/api/v1/events", {
      cookie: organiser.cookie,
      body: form({ organiserGroupId: otherGroup })
    })
    expect(denied.status).toBe(403)
    expect((await h.request("/api/v1/events", { cookie: member.cookie, body: form() })).status).toBe(403)
    const created = await h.request("/api/v1/events", {
      cookie: organiser.cookie,
      body: form({ organiserGroupId: gigGroup })
    })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    expect((await t.db.select().from(event).where(eq(event.id, id)))[0]).toMatchObject({
      status: "Draft",
      createdBy: organiser.member.id
    })

    const managed = await json(await h.request("/api/v1/events/managed", { cookie: organiser.cookie }))
    expect((managed.items as { id: string }[]).map((item) => item.id)).toEqual([id])
    expect(managed.permissions).toEqual({ create: true, administer: false, scheduleRehearsals: false })
    const all = await json(await h.request("/api/v1/events/managed?scope=all", { cookie: admin.cookie }))
    expect((all.items as { id: string }[]).map((item) => item.id)).toEqual(expect.arrayContaining([id, foreign]))
    expect(all.permissions).toEqual({ create: true, administer: true, scheduleRehearsals: true })

    const editor = await h.request(`/api/v1/events/${id}/editor`, { cookie: organiser.cookie })
    expect(editor.status).toBe(200)
    expect(await json(editor)).toMatchObject({
      id,
      status: "Draft",
      values: { organiserGroupId: gigGroup }
    })
    for (const hidden of [foreign, crypto.randomUUID(), "not-an-id"]) {
      expect((await h.request(`/api/v1/events/${hidden}/editor`, { cookie: organiser.cookie })).status).toBe(404)
    }
    expect((await h.request(`/api/v1/events/${foreign}/editor`, { cookie: admin.cookie })).status).toBe(200)

    const moveAway = await h.request(`/api/v1/events/${id}`, {
      method: "PUT",
      cookie: organiser.cookie,
      body: form({ organiserGroupId: otherGroup })
    })
    expect(moveAway.status).toBe(403)
    for (const [path, init] of [
      [`/api/v1/events/${foreign}`, { method: "PUT", body: form({ organiserGroupId: gigGroup }) }],
      [`/api/v1/events/${foreign}/status`, { body: { status: "Cancelled" } }],
      [`/api/v1/events/${foreign}`, { method: "DELETE" }]
    ] as const) {
      expect((await h.request(path, { ...init, cookie: organiser.cookie })).status).toBe(403)
    }
    for (const path of ["/api/v1/events/locations", "/api/v1/events/absence-reasons"]) {
      expect((await h.request(path, { cookie: organiser.cookie })).status).toBe(403)
    }
  })

  test("an Event moves through its lifecycle, and its deletion says first what it removes", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const singer = await h.signedIn()
    const created = await h.request("/api/v1/events", {
      cookie: admin.cookie,
      body: form({ type: "Gig", participationMode: "ResponseRequired" })
    })
    const { id } = (await created.json()) as { id: string }
    const status = (value: string) =>
      h.request(`/api/v1/events/${id}/status`, { cookie: admin.cookie, body: { status: value } })

    expect((await h.request(`/api/v1/events/${id}`, { cookie: singer.cookie })).status).toBe(404)
    expect(await json(await status("Cancelled"))).toEqual({ code: "STATUS_CHANGE_NOT_ALLOWED" })
    expect((await status("Published")).status).toBe(204)
    expect(await json(await status("Draft"))).toEqual({ code: "STATUS_CHANGE_NOT_ALLOWED" })
    expect(
      (await h.request(`/api/v1/events/${id}/response`, { cookie: singer.cookie, body: { answer: "Yes" } })).status
    ).toBe(200)
    expect((await status("Cancelled")).status).toBe(204)
    expect(await json(await h.request(`/api/v1/events/${id}`, { cookie: singer.cookie }))).toMatchObject({
      status: "Cancelled",
      permissions: { respond: false }
    })
    expect((await status("Published")).status).toBe(204)

    const editor = await json(await h.request(`/api/v1/events/${id}/editor`, { cookie: admin.cookie }))
    expect(editor.impact).toEqual({ responses: 1, registrations: 0, attendance: 0 })
    expect(await json(await h.request(`/api/v1/events/${id}/responses`, { cookie: admin.cookie }))).toMatchObject({
      counts: { Yes: 1, No: 0, Maybe: 0 },
      responses: [{ userId: singer.member.id, answer: "Yes", late: false }]
    })

    const blank = await h.request(`/api/v1/events/${id}`, {
      method: "PUT",
      cookie: admin.cookie,
      body: form({ type: "Gig", title: "  ", participationMode: "ResponseRequired" })
    })
    expect(await json(blank)).toEqual({ code: "TITLE_REQUIRED" })
    const unparsable = await h.request(`/api/v1/events/${id}`, {
      method: "PUT",
      cookie: admin.cookie,
      body: form({ schedule: { allDay: false, startsAt: "tomorrow", endsAt: `${firstDay}T20:00` } })
    })
    expect(unparsable.status).toBe(400)
    // Strands the Response the Event already has, which the database's trigger refuses.
    const locked = await h.request(`/api/v1/events/${id}`, {
      method: "PUT",
      cookie: admin.cookie,
      body: form({ type: "Gig", participationMode: "None" })
    })
    expect(await json(locked)).toEqual({ code: "PARTICIPATION_MODE_LOCKED" })

    expect((await h.request(`/api/v1/events/${id}`, { method: "DELETE", cookie: admin.cookie })).status).toBe(204)
    expect((await h.request(`/api/v1/events/${id}/editor`, { cookie: admin.cookie })).status).toBe(404)
  })

  test("the Board previews, creates and publishes a Choir's Rehearsal series around the dates already taken", async () => {
    const board = await boardMember()
    const choirName = uniqueName("Choir for schedule")
    const choir = await t.choir(choirName)
    const preview = (cookie: string) =>
      h.request("/api/v1/events/rehearsal-schedule/preview", {
        cookie,
        body: { choirGroupId: choir, weekday: 2, firstDay, lastDay }
      })

    const first = await json(await preview(board.cookie))
    const dates = (first.dates as { date: string; taken: boolean }[]).map(({ date }) => date)
    expect(dates).toHaveLength(3)
    const busy = dates[1] as string
    await stored({
      type: "Rehearsal",
      title: "Extra",
      schedule: { allDay: false, startsAt: new Date(`${busy}T10:00:00Z`), endsAt: new Date(`${busy}T12:00:00Z`) },
      targets: [{ groupId: choir, voiceFamily: null }]
    })
    const again = await json(await preview(board.cookie))
    expect((again.dates as { taken: boolean }[]).map(({ taken }) => taken)).toEqual([false, true, false])

    const reversed = await h.request("/api/v1/events/rehearsal-schedule/preview", {
      cookie: board.cookie,
      body: { choirGroupId: choir, weekday: 2, firstDay: lastDay, lastDay: firstDay }
    })
    expect(await json(reversed)).toEqual({ code: "LAST_DAY_BEFORE_FIRST" })

    const series = await h.request("/api/v1/events/rehearsal-series", {
      cookie: board.cookie,
      body: {
        name: uniqueName("KK rehearsals"),
        choirGroupId: choir,
        title: "Rehearsal",
        dates: dates.filter((date) => date !== busy),
        startTime: "18:30",
        endTime: "21:00",
        locationId: null
      }
    })
    expect(series.status).toBe(201)
    expect(await json(series)).toMatchObject({ count: 2 })
    const otherChoir = await t.choir()
    const otherSeries = await h.request("/api/v1/events/rehearsal-series", {
      cookie: board.cookie,
      body: {
        name: uniqueName("Other choir"),
        choirGroupId: otherChoir,
        title: "Other rehearsal",
        dates: [firstDay],
        startTime: "18:00",
        endTime: "20:00",
        locationId: null
      }
    })
    expect(otherSeries.status).toBe(201)

    const schedule = await json(
      await h.request(`/api/v1/events/rehearsal-schedule?choir=${choir}`, { cookie: board.cookie })
    )
    expect(schedule.canManageSeries).toBe(true)
    const rows = schedule.rehearsals as { id: string; status: string; choir: { type: string } }[]
    // The Extra rehearsal outside a Series is not the schedule's to list.
    expect(rows.map(({ status, choir: label }) => [status, label.type])).toEqual([
      ["Draft", "choir"],
      ["Draft", "choir"]
    ])
    expect((schedule.choirs as { id: string }[]).map(({ id }) => id)).toContain(choir)

    const hall = await h.request("/api/v1/events/locations", {
      cookie: (await h.signedIn({ role: "admin" })).cookie,
      body: { name: uniqueName("Repsalen") }
    })
    const { id: hallId } = (await hall.json()) as { id: string }
    const [one, two] = rows as [(typeof rows)[number], (typeof rows)[number]]
    expect(
      (
        await h.request(`/api/v1/events/${one.id}/location`, {
          method: "PUT",
          cookie: board.cookie,
          body: { locationId: hallId }
        })
      ).status
    ).toBe(204)
    const editor = await json(await h.request(`/api/v1/events/${one.id}/editor`, { cookie: board.cookie }))
    expect(editor.values).toMatchObject({ locationId: hallId, organiserGroupId: choir })

    const rehearsal = (overrides: Record<string, unknown> = {}) =>
      form({
        type: "Rehearsal",
        title: "Rehearsal with guest",
        schedule: {
          allDay: false,
          startsAt: (editor.values as { startsAt: string }).startsAt,
          endsAt: (editor.values as { endsAt: string }).endsAt
        },
        participationMode: "ResponseRequiredStrict",
        organiserGroupId: choir,
        targets: [{ groupId: choir }],
        ...overrides
      })
    const save = (body: unknown) => h.request(`/api/v1/events/${one.id}`, { method: "PUT", cookie: board.cookie, body })
    expect((await save(rehearsal())).status).toBe(204)
    expect((await save(rehearsal({ targets: [{ groupId: choir, voiceFamily: "B" }] }))).status).toBe(403)
    expect((await save(rehearsal({ type: "Gig" }))).status).toBe(403)
    expect((await save(rehearsal({ organiserGroupId: undefined }))).status).toBe(403)

    const published = await h.request("/api/v1/events/rehearsal-schedule/publish", {
      cookie: board.cookie,
      body: { eventIds: [one.id, two.id] }
    })
    expect(await json(published)).toEqual({ published: 2 })
    const singer = await h.signedIn()
    await joining(singer.member.id, choir)
    const calendar = (await json(await h.request("/api/v1/events", { cookie: singer.cookie }))).items as {
      id: string
      rehearsalKind: string
      rehearsalChoir: string | null
    }[]
    expect(calendar.find(({ id }) => id === one.id)).toMatchObject({
      rehearsalKind: "ChoirRehearsal",
      rehearsalChoir: choirName
    })
    const cancelled = await h.request(`/api/v1/events/${one.id}/status`, {
      cookie: board.cookie,
      body: { status: "Cancelled" }
    })
    expect(cancelled.status).toBe(204)
    expect((await h.request(`/api/v1/events/${two.id}`, { method: "DELETE", cookie: board.cookie })).status).toBe(204)
    const left = await t.db
      .select()
      .from(event)
      .where(inArray(event.id, [one.id, two.id]))
    expect(left.map(({ id, status }) => [id, status])).toEqual([[one.id, "Cancelled"]])
  })

  test("unrelated Position holders cannot schedule and the Board cannot edit Sectional rehearsals", async () => {
    const choir = await t.choir()
    const section = await t.group("section", choir)
    const librarian = await h.signedIn()
    await joining(librarian.member.id, choir)
    await t.db.insert(positionAppointment).values({
      userId: librarian.member.id,
      contextGroupId: choir,
      positionCode: PositionCode.MusicLibrarian,
      startDate: "2020-01-01"
    })
    const gigLeader = await h.signedIn()
    await t.representative(gigLeader.member.id, await t.group("gig-group"))
    for (const holder of [gigLeader, librarian]) {
      expect((await h.request("/api/v1/events/rehearsal-schedule", { cookie: holder.cookie })).status).toBe(403)
      const preview = await h.request("/api/v1/events/rehearsal-schedule/preview", {
        cookie: holder.cookie,
        body: { choirGroupId: choir, weekday: 2, firstDay, lastDay }
      })
      expect(preview.status).toBe(403)
    }

    const admin = await h.signedIn({ role: "admin" })
    const series = await json(
      await h.request("/api/v1/events/rehearsal-series", {
        cookie: admin.cookie,
        body: {
          name: uniqueName("Series"),
          choirGroupId: choir,
          title: "Rehearsal",
          dates: [firstDay],
          startTime: "18:00",
          endTime: "20:00",
          locationId: null
        }
      })
    )
    const sectional = await stored(
      {
        type: "Rehearsal",
        title: "Sectional",
        organiserGroupId: choir,
        targets: [{ groupId: section, voiceFamily: null }],
        seriesId: series.seriesId as string
      },
      false
    )
    const board = await boardMember()
    expect(
      (await json(await h.request("/api/v1/me/capabilities", { cookie: board.cookie }))).permissions
    ).toMatchObject({ admin: false, manageOrganisation: false, scheduleRehearsals: true })
    expect((await h.request("/api/v1/admin/overview", { cookie: board.cookie })).status).toBe(403)
    const schedule = await json(
      await h.request(`/api/v1/events/rehearsal-schedule?choir=${choir}`, { cookie: board.cookie })
    )
    expect((schedule.rehearsals as { title: string }[]).map(({ title }) => title)).toEqual(["Rehearsal"])
    expect((await h.request(`/api/v1/events/${sectional}/editor`, { cookie: board.cookie })).status).toBe(404)
    const moved = await h.request(`/api/v1/events/${sectional}/location`, {
      method: "PUT",
      cookie: board.cookie,
      body: { locationId: null }
    })
    expect(moved.status).toBe(403)
    const publish = await h.request("/api/v1/events/rehearsal-schedule/publish", {
      cookie: board.cookie,
      body: { eventIds: [sectional] }
    })
    expect(publish.status).toBe(403)
    expect((await t.db.select().from(event).where(eq(event.id, sectional)))[0]?.status).toBe("Draft")
  })

  test("a current Dirigent manages individual Rehearsals in their Choir's Series", async () => {
    const choir = await t.choir()
    const otherChoir = await t.choir()
    const conductor = await h.signedIn()
    const appointmentId = await t.representative(conductor.member.id, choir)
    const admin = await h.signedIn({ role: "admin" })
    const schedulePath = "/api/v1/events/rehearsal-schedule"
    const { cookie } = conductor
    const schedule = () => h.request(schedulePath, { cookie })
    const editor = (id: string) => h.request(`/api/v1/events/${id}/editor`, { cookie })
    const preview = (choirGroupId: string) =>
      h.request(`${schedulePath}/preview`, { cookie, body: { choirGroupId, weekday: 2, firstDay, lastDay } })
    const generate = (choirGroupId: string, as = cookie) =>
      h.request("/api/v1/events/rehearsal-series", {
        cookie: as,
        body: {
          choirGroupId,
          name: uniqueName("Series"),
          title: uniqueName("Rehearsal"),
          dates: [firstDay, lastDay],
          startTime: "18:00",
          endTime: "20:00",
          locationId: null
        }
      })
    const publish = (eventIds: string[]) => h.request(`${schedulePath}/publish`, { cookie, body: { eventIds } })

    expect((await json(await h.request("/api/v1/events", { cookie }))).permissions).toEqual({
      create: false,
      administer: false,
      scheduleRehearsals: true
    })
    expect((await json(await h.request("/api/v1/me/capabilities", { cookie }))).permissions).toMatchObject({
      admin: false,
      manageOrganisation: false,
      scheduleRehearsals: true
    })
    expect((await h.request("/api/v1/admin/overview", { cookie })).status).toBe(403)
    expect((await preview(choir)).status).toBe(403)
    expect((await preview(otherChoir)).status).toBe(403)
    expect((await generate(choir)).status).toBe(403)
    expect((await generate(otherChoir)).status).toBe(403)
    const created = await generate(choir, admin.cookie)
    expect(created.status).toBe(201)
    const { seriesId } = (await created.json()) as { seriesId: string }
    const otherSeries = await generate(otherChoir, admin.cookie)
    expect(otherSeries.status).toBe(201)
    const foreign = await json(await h.request(`${schedulePath}?choir=${otherChoir}`, { cookie: admin.cookie }))
    const [other] = foreign.rehearsals as [{ id: string }]
    const extra = await stored(
      { type: "Rehearsal", organiserGroupId: choir, targets: [{ groupId: choir, voiceFamily: null }] },
      false
    )
    const section = await t.group("section", choir)
    const sectional = await stored(
      {
        type: "Rehearsal",
        organiserGroupId: choir,
        seriesId,
        targets: [{ groupId: section, voiceFamily: null }]
      },
      false
    )
    const mismatched = await stored(
      {
        type: "Rehearsal",
        organiserGroupId: otherChoir,
        seriesId,
        targets: [{ groupId: choir, voiceFamily: null }]
      },
      false
    )

    const listed = await schedule()
    expect(listed.status).toBe(200)
    const body = await json(listed)
    expect(body.canManageSeries).toBe(false)
    expect(body.choirs).toEqual([{ id: choir, label: expect.any(Object) }])
    const rows = body.rehearsals as { id: string; choirGroupId: string }[]
    expect(rows.map(({ choirGroupId }) => choirGroupId)).toEqual([choir, choir])
    const [one, two] = rows as [(typeof rows)[number], (typeof rows)[number]]
    expect((await h.request(`${schedulePath}?choir=${otherChoir}`, { cookie })).status).toBe(403)
    for (const id of [other.id, extra, sectional, mismatched]) expect((await editor(id)).status).toBe(404)

    const gigGroup = await t.group("gig-group")
    await t.representative(conductor.member.id, gigGroup)
    const gig = await stored({ type: "Gig", organiserGroupId: gigGroup }, false)
    expect((await editor(gig)).status).toBe(200)
    expect((await publish([one.id])).status).toBe(403)
    expect((await publish([one.id, two.id])).status).toBe(403)
    expect((await t.db.select({ status: event.status }).from(event).where(eq(event.id, one.id)))[0]?.status).toBe(
      "Draft"
    )

    expect((await editor(one.id)).status).toBe(200)
    const save = (organiserGroupId: string, targetGroupId: string) =>
      h.request(`/api/v1/events/${one.id}`, {
        method: "PUT",
        cookie,
        body: form({
          type: "Rehearsal",
          organiserGroupId,
          targets: [{ groupId: targetGroupId }],
          participationMode: "ResponseRequiredStrict"
        })
      })
    expect((await save(choir, choir)).status).toBe(204)
    expect((await save(choir, otherChoir)).status).toBe(403)
    expect((await save(gigGroup, choir)).status).toBe(403)
    expect(
      (await h.request(`/api/v1/events/${one.id}/location`, { method: "PUT", cookie, body: { locationId: null } }))
        .status
    ).toBe(204)
    expect((await h.request(`/api/v1/events/${one.id}/status`, { cookie, body: { status: "Published" } })).status).toBe(
      204
    )
    expect((await h.request(`/api/v1/events/${one.id}/status`, { cookie, body: { status: "Cancelled" } })).status).toBe(
      204
    )
    expect((await h.request(`/api/v1/events/${two.id}`, { method: "DELETE", cookie })).status).toBe(204)

    await t.db.update(positionAppointment).set({ endDate: today }).where(eq(positionAppointment.id, appointmentId))
    expect((await schedule()).status).toBe(403)
    expect((await json(await h.request("/api/v1/me/capabilities", { cookie }))).permissions).toMatchObject({
      admin: false,
      scheduleRehearsals: false
    })
    expect((await editor(one.id)).status).toBe(404)

    await t.db.update(positionAppointment).set({ endDate: null }).where(eq(positionAppointment.id, appointmentId))
    await t.archiveGroup(choir)
    expect((await schedule()).status).toBe(403)
    expect((await editor(one.id)).status).toBe(404)
  })

  test("fixed Event paths reach their collection handlers", async () => {
    const admin = await h.signedIn({ role: "admin" })
    for (const [path, expected] of [
      ["managed", { items: expect.any(Array) }],
      ["form-options", { locations: expect.any(Array) }],
      ["locations", { items: expect.any(Array) }],
      ["absence-reasons", { items: expect.any(Array) }],
      ["rehearsal-schedule", { rehearsals: expect.any(Array) }]
    ] as const) {
      const response = await h.request(`/api/v1/events/${path}`, { cookie: admin.cookie })
      expect(response.status).toBe(200)
      expect(await json(response)).toMatchObject(expected)
    }
  })

  test("an Admin keeps the Locations and Absence reasons, which refuse duplicates", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const member = await h.signedIn()
    const name = uniqueName("Aulan")
    const created = await h.request("/api/v1/events/locations", {
      cookie: admin.cookie,
      body: { name, mapUrl: "https://maps.example/aulan" }
    })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const twice = await h.request("/api/v1/events/locations", { cookie: admin.cookie, body: { name } })
    expect(await json(twice)).toEqual({ code: "LOCATION_NAME_TAKEN" })
    const unsafe = await h.request(`/api/v1/events/locations/${id}`, {
      method: "PUT",
      cookie: admin.cookie,
      body: { name, mapUrl: "javascript:alert(1)" }
    })
    expect(await json(unsafe)).toEqual({ code: "INVALID_MAP_URL" })
    expect(
      (await h.request(`/api/v1/events/locations/${id}/archive`, { method: "POST", cookie: admin.cookie })).status
    ).toBe(204)
    const list = await json(await h.request("/api/v1/events/locations", { cookie: admin.cookie }))
    expect((list.items as { id: string; active: boolean }[]).find((row) => row.id === id)).toMatchObject({
      active: false,
      eventCount: 0
    })
    expect(
      await json(await h.request(`/api/v1/events/locations/${id}/archive`, { method: "POST", cookie: admin.cookie }))
    ).toEqual({ code: "LOCATION_ARCHIVED" })

    const label = uniqueName("Work")
    const reason = await h.request("/api/v1/events/absence-reasons", { cookie: admin.cookie, body: { label } })
    const { id: reasonId } = (await reason.json()) as { id: string }
    expect(
      await json(await h.request("/api/v1/events/absence-reasons", { cookie: admin.cookie, body: { label } }))
    ).toEqual({ code: "ABSENCE_REASON_LABEL_TAKEN" })
    const renamed = await h.request(`/api/v1/events/absence-reasons/${reasonId}`, {
      method: "PUT",
      cookie: admin.cookie,
      body: { label: `${label} trip` }
    })
    expect(renamed.status).toBe(204)
    expect(
      (await h.request(`/api/v1/events/absence-reasons/${reasonId}/archive`, { method: "POST", cookie: admin.cookie }))
        .status
    ).toBe(204)
    for (const [path, body] of [
      ["/api/v1/events/locations", { name: uniqueName("Hall") }],
      ["/api/v1/events/absence-reasons", { label: uniqueName("Ill") }],
      [`/api/v1/events/absence-reasons/${reasonId}/archive`, undefined]
    ] as const) {
      expect((await h.request(path, { cookie: member.cookie, body, method: "POST" })).status).toBe(403)
    }
  })
  test("recent event self-report and staff attendance use the same protected record", async () => {
    const choirId = await t.choir()
    const singer = await h.signedIn()
    const outsider = await h.signedIn()
    const admin = await h.signedIn({ role: "admin" })
    await joining(singer.member.id, choirId)
    const eventId = await stored({
      type: "Concert",
      targets: [{ groupId: choirId, voiceFamily: null }],
      participationMode: "ResponseRequired",
      schedule: {
        allDay: false,
        startsAt: new Date(Date.now() - 3 * 3600_000),
        endsAt: new Date(Date.now() - 3600_000)
      }
    })
    const path = `/api/v1/events/${eventId}`
    const ownPage = await json(await h.request(path, { cookie: singer.cookie }))
    expect(ownPage.attendance).toEqual({ own: null, canSelfReport: true, canManage: false })
    expect((await h.request("/api/v1/events?cursor=invalid", { cookie: singer.cookie })).status).toBe(400)
    const recent = await json(
      await h.request("/api/v1/events?when=recent&type=Concert&limit=20", { cookie: singer.cookie })
    )
    expect(recent.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: eventId })]))
    expect((await h.request(`${path}/attendance`, { cookie: singer.cookie })).status).toBe(404)
    const record = (cookie: string, input: Record<string, unknown>) =>
      h.request(`${path}/attendance`, { method: "POST", cookie, body: input })
    expect((await record(outsider.cookie, { kind: "self", status: "Present" })).status).toBe(409)
    expect((await record(singer.cookie, { kind: "self", status: "Present" })).status).toBe(204)
    const roster = await json(await h.request(`${path}/attendance`, { cookie: admin.cookie }))
    expect(roster.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: singer.member.id, status: "Present", selfReported: true })
      ])
    )
    expect(
      (await record(admin.cookie, { kind: "management", subjectId: singer.member.id, status: "Absent" })).status
    ).toBe(204)
    expect((await record(singer.cookie, { kind: "self", status: "Present" })).status).toBe(409)
    expect((await json(await h.request(path, { cookie: singer.cookie }))).attendance).toEqual({
      own: { status: "Absent", selfReported: false },
      canSelfReport: false,
      canManage: false
    })
    expectSuccess(await changeEventStatus(t.db, { eventId, status: "Cancelled" }))
    expect((await json(await h.request(`${path}/attendance`, { cookie: admin.cookie }))).canEdit).toBe(false)
    expect(
      (await record(admin.cookie, { kind: "management", subjectId: singer.member.id, status: "Present" })).status
    ).toBe(409)
  })
})

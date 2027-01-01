import { afterAll, expect, test } from "bun:test"
import { placeSinger } from "@/features/org-structure"
import { insertMemberships } from "@test/memberships"
import { eq } from "drizzle-orm"
import { getEnv } from "@/core/config/env"
import { activityDelivery } from "@/core/db/schema/activity"
import { event, eventTarget } from "@/core/db/schema/events"
import { describeWithDatabase } from "@test/database"
import { associationMembership } from "@/core/db/schema/association-membership"
import { changeEventStatus } from "../lifecycle"
import { createEventsTestDatabase, expectSuccess, uniqueName } from "../test-support"
import { createEventsApi, firstDay } from "./test-support"

const env = getEnv()
const database = await createEventsTestDatabase()

describeWithDatabase("the calendar, Responses and attendance over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const { h, json, joining, stored, form } = createEventsApi(t)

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

  test("an Event for everyone in CSK reaches Former members only when it includes them", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const external = await h.signedIn()
    const former = await h.signedIn()
    await t.db
      .insert(associationMembership)
      .values({ userId: former.member.id, status: "former", startDate: "2020-01-01" })
    const eventId = await stored({ participationMode: "ResponseRequired" })
    const path = `/api/v1/events/${eventId}`

    async function reaches({ cookie }: { cookie: string }) {
      const calendar = await json(await h.request("/api/v1/events", { cookie }))
      const isListed = (calendar.items as { id: string }[]).some(({ id }) => id === eventId)
      const page = await h.request(path, { cookie })
      const answer = await h.request(`${path}/response`, { cookie, body: { answer: "Yes" } })
      expect([isListed, page.ok]).toEqual([answer.ok, answer.ok])
      return answer.ok
    }
    async function save(changes: Record<string, unknown>) {
      const body = form({ participationMode: "ResponseRequired", ...changes })
      expect((await h.request(path, { method: "PUT", cookie: admin.cookie, body })).status).toBe(204)
      const editor = await json(await h.request(`${path}/editor`, { cookie: admin.cookie }))
      return (editor.values as { includeFormer: boolean }).includeFormer
    }

    expect(await reaches(external)).toBe(true)
    expect(await reaches(former)).toBe(false)
    expect(await save({ includeFormer: true })).toBe(true)
    expect(await reaches(former)).toBe(true)
    expect(await save({ includeFormer: true, targets: [{ groupId: await t.choir() }] })).toBe(false)
  })

  test("an Event that loses its Target is hidden from Members, not shown to everyone", async () => {
    const member = await h.signedIn()
    const choirId = await t.choir()
    await t.member(member.member.id, choirId)
    const eventId = await stored({
      participationMode: "ResponseRequired",
      targets: [{ groupId: choirId, voiceFamily: null }]
    })
    const path = `/api/v1/events/${eventId}`
    expect((await h.request(path, { cookie: member.cookie })).status).toBe(200)

    await t.db.delete(eventTarget).where(eq(eventTarget.eventId, eventId))
    expect((await h.request(path, { cookie: member.cookie })).status).toBe(404)
    const answer = await h.request(`${path}/response`, { cookie: member.cookie, body: { answer: "Yes" } })
    expect(answer.ok).toBe(false)
    const calendar = await json(await h.request("/api/v1/events", { cookie: member.cookie }))
    expect((calendar.items as { id: string }[]).map(({ id }) => id)).not.toContain(eventId)
  })

  test("the Event form must say who the Event is for", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const create = (body: object) => h.request("/api/v1/events", { cookie: admin.cookie, body })
    const { audienceAll: _, ...unsaid } = form()
    expect((await create(unsaid)).status).toBe(400)
    const refused = await create(form({ audienceAll: false }))
    expect((await json(refused)).code).toBe("AUDIENCE_CHOICE_REQUIRED")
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
    await t.db.insert(associationMembership).values([
      { userId: singer.member.id, status: "active", startDate: "2024-08-20" },
      { userId: other.member.id, status: "passive", startDate: "2024-08-20" }
    ])
    const responsePath = `/api/v1/events/${eventId}/responses`
    expect((await h.request(responsePath, { cookie: other.cookie })).status).toBe(404)
    expect((await h.request(responsePath)).status).toBe(401)
    const manager = await h.signedIn({ name: "Organiser" })
    const organiserGroupId = await t.group("gig-group")
    await t.representative(manager.member.id, organiserGroupId)
    await t.db.update(event).set({ organiserGroupId }).where(eq(event.id, eventId))
    expect(await json(await h.request(responsePath, { cookie: manager.cookie }))).toMatchObject({
      responses: [
        {
          name: "Ada Singer",
          associationStatus: "active",
          answer: "No",
          respondedAt: expect.any(String),
          comment: "Fever",
          absenceReasonId: reasonId
        }
      ],
      notAnswered: expect.arrayContaining([{ name: "Bo Singer", id: other.member.id, associationStatus: "passive" }])
    })
    expect(await json(await h.request(responsePath, { cookie: admin.cookie }))).toMatchObject({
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
    await insertMemberships(
      t.db,
      { userId: singer.member.id, groupId: section, voice: "B1", startDate: "2020-01-01", endDate: firstDay },
      { userId: singer.member.id, groupId: section, voice: "B2", startDate: firstDay },
      { userId: singer.member.id, groupId: otherSection, voice: "B1", startDate: "2020-01-01" },
      { userId: waiting.member.id, groupId: section, voice: "B1", startDate: "2020-01-01" }
    )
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
          associationStatus: null,
          answer: "Yes",
          respondedAt: expect.any(String),
          comment: null,
          absenceReasonId: null,
          reasonLabel: null,
          reasonText: null,
          late: false
        }
      ]),
      notAnswered: expect.arrayContaining([
        { id: waiting.member.id, name: "Unanswered singer", associationStatus: null }
      ])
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

  test("an open Event asks only active capability matches and accepts volunteers", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const active = await h.signedIn()
    const passive = await h.signedIn()
    const unclassified = await h.signedIn()
    const volunteer = await h.signedIn()
    const choir = await t.choir()
    await t.db.insert(associationMembership).values([
      { userId: active.member.id, status: "active", startDate: "2020-01-01" },
      { userId: passive.member.id, status: "passive", startDate: "2020-01-01" }
    ])
    for (const { member, cookie } of [active, passive, unclassified]) {
      await joining(member.id, choir)
      expect(
        (await h.request(`/api/v1/members/${member.id}/profile`, { method: "PUT", cookie, body: { voices: ["B2"] } }))
          .status
      ).toBe(200)
    }
    const id = await stored({
      audienceAll: true,
      audienceMembership: { active: true, passive: false, former: false },
      participationMode: "ResponseRequired",
      targets: [{ groupId: choir, voiceFamily: null, voiceCapability: "B2" }]
    })
    const path = `/api/v1/events/${id}`
    const roster = async () => json(await h.request(`${path}/responses`, { cookie: admin.cookie }))
    expect(await roster()).toMatchObject({ allExpected: true })
    const outstanding = (await roster()).notAnswered as { id: string }[]
    expect(outstanding.map(({ id }) => id).sort()).toEqual([active.member.id, unclassified.member.id].sort())
    expect(await json(await h.request(`${path}/editor`, { cookie: admin.cookie }))).toMatchObject({
      values: {
        audienceMembership: { active: true, passive: false, former: false },
        visibleToAll: true,
        targets: [{ voiceCapability: "B2" }]
      }
    })
    for (const { cookie } of [passive, volunteer]) {
      expect(await json(await h.request(path, { cookie }))).toMatchObject({
        audienceMembership: { active: true, passive: false, former: false },
        permissions: { respond: true }
      })
      const calendar = await json(await h.request("/api/v1/events?limit=100", { cookie }))
      expect(calendar.items).toContainEqual(expect.objectContaining({ id, inAudience: false, response: null }))
      expect((await h.request(`${path}/response`, { cookie, body: { answer: "Yes" } })).status).toBe(200)
    }
    expect(await roster()).toMatchObject({ counts: { Yes: 2 }, notAnswered: outstanding })
  })

  test("capability targeting follows current ticks in the calendar, responses and attendance", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const singer = await h.signedIn()
    const assigned = await h.signedIn()
    const choir = await t.choir()
    await t.group("section", choir)
    expect(
      (
        await placeSinger(t.db, {
          userId: assigned.member.id,
          choirId: choir,
          voice: "B2",
          startDate: "2020-01-01"
        })
      ).success
    ).toBe(true)
    const capability = { groupId: choir, voiceCapability: "B2" } as const
    const [upcoming, past] = await Promise.all([
      stored({ targets: [{ ...capability, voiceFamily: null }], participationMode: "ResponseRequired" }),
      stored({
        targets: [{ ...capability, voiceFamily: null }],
        participationMode: "ResponseRequiredStrict",
        schedule: {
          allDay: false,
          startsAt: new Date(Date.now() - 3 * 3600_000),
          endsAt: new Date(Date.now() - 3600_000)
        }
      })
    ])
    const path = `/api/v1/events/${upcoming}`
    const pastPath = `/api/v1/events/${past}`
    const page = (cookie = singer.cookie, url = path) => h.request(url, { cookie })
    const respond = () => h.request(`${path}/response`, { cookie: singer.cookie, body: { answer: "Yes" } })
    const declare = async (voices: string[]) => {
      expect(
        (
          await h.request(`/api/v1/members/${singer.member.id}/profile`, {
            method: "PUT",
            cookie: singer.cookie,
            body: { voices }
          })
        ).status
      ).toBe(200)
    }
    const roster = async () => json(await h.request(`${path}/responses`, { cookie: admin.cookie }))
    expect((await page()).status).toBe(404)
    expect((await page(assigned.cookie)).status).toBe(200)
    expect((await respond()).status).toBe(409)
    await declare(["B2"])
    expect((await page()).status).toBe(404) // A capability does not grant Group Membership.
    await joining(singer.member.id, choir)
    expect(await json(await page())).toMatchObject({
      targets: [{ group: { type: "choir" }, voiceFamily: null, voiceCapability: "B2" }],
      permissions: { respond: true }
    })
    expect((await json(await page(singer.cookie, "/api/v1/events"))).items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: upcoming })])
    )
    expect(await roster()).toMatchObject({
      notAnswered: expect.arrayContaining([
        expect.objectContaining({ id: assigned.member.id }),
        expect.objectContaining({ id: singer.member.id })
      ])
    })
    expect((await respond()).status).toBe(200)
    expect(await json(await page(singer.cookie, pastPath))).toMatchObject({ attendance: { canSelfReport: true } })
    expect(
      (
        await h.request(`${pastPath}/attendance`, {
          cookie: singer.cookie,
          method: "POST",
          body: { kind: "self", status: "Present" }
        })
      ).status
    ).toBe(204)
    await declare([])
    expect((await page()).status).toBe(404)
    expect((await page(singer.cookie, pastPath)).status).toBe(404)
    expect(await roster()).toMatchObject({
      responses: expect.arrayContaining([expect.objectContaining({ userId: singer.member.id, answer: "Yes" })])
    })
    expect((await page(assigned.cookie)).status).toBe(200)
    const rejected = await h.request(path, {
      method: "PUT",
      cookie: admin.cookie,
      body: form({ targets: [{ groupId: choir }] })
    })
    expect(rejected.status).toBe(403)
    const accepted = await h.request(path, {
      method: "PUT",
      cookie: admin.cookie,
      body: form({
        targets: [capability],
        participationMode: "ResponseRequired",
        voiceCapabilityTargetsSupported: true
      })
    })
    expect(accepted.status).toBe(204)
    const invalid = await h.request("/api/v1/events", {
      cookie: admin.cookie,
      body: form({ targets: [{ ...capability, voiceFamily: "B" }] })
    })
    expect(invalid.status).toBe(400)
  })
})

import { afterAll, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { eq, inArray } from "drizzle-orm"
import { event } from "@/core/db/schema/events"
import { positionAppointment } from "@/core/db/schema/org-structure"
import { describeWithDatabase } from "@test/database"
import { createEventsTestDatabase, uniqueName } from "../test-support"
import { createEventsApi, firstDay, lastDay } from "./test-support"

const today = stockholmToday()
const database = await createEventsTestDatabase()

describeWithDatabase("the rehearsal schedule over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const { h, json, joining, boardMember, stored, form } = createEventsApi(t)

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
      targets: [{ groupId: choir }]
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
    // The Extra rehearsal outside a Series is on the day that the Series skipped.
    expect(rows.map(({ status, choir: label }) => [status, label.type])).toEqual([
      ["Draft", "choir"],
      ["Published", "choir"],
      ["Draft", "choir"]
    ])
    expect((schedule.choirs as { id: string }[]).map(({ id }) => id)).toContain(choir)

    const hall = await h.request("/api/v1/events/locations", {
      cookie: (await h.signedIn({ role: "admin" })).cookie,
      body: { name: uniqueName("Repsalen") }
    })
    const { id: hallId } = (await hall.json()) as { id: string }
    const [one, , two] = rows as [(typeof rows)[number], (typeof rows)[number], (typeof rows)[number]]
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
    expect((await save(rehearsal({ targets: [{ voiceCapability: "B2" }] }))).status).toBe(403)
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
        targets: [{ groupId: section }],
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

  test("a current Dirigent manages their Choir's individual Rehearsals", async () => {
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
      hasOwnEvents: false,
      createOfficial: ["Rehearsal", "Rephelg"],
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
    const extra = await stored({ type: "Rehearsal", organiserGroupId: choir, targets: [{ groupId: choir }] }, false)
    const section = await t.group("section", choir)
    const sectional = await stored(
      {
        type: "Rehearsal",
        organiserGroupId: choir,
        seriesId,
        targets: [{ groupId: section }]
      },
      false
    )
    const mismatched = await stored(
      {
        type: "Rehearsal",
        organiserGroupId: otherChoir,
        seriesId,
        targets: [{ groupId: choir }]
      },
      false
    )

    const listed = await schedule()
    expect(listed.status).toBe(200)
    const body = await json(listed)
    expect(body.canManageSeries).toBe(false)
    expect(body.choirs).toEqual([{ id: choir, label: expect.any(Object) }])
    const rows = body.rehearsals as { id: string; choirGroupId: string }[]
    expect(rows.map(({ choirGroupId }) => choirGroupId)).toEqual([choir, choir, choir])
    const [one, two] = rows.filter(({ id }) => id !== extra) as [(typeof rows)[number], (typeof rows)[number]]
    expect((await h.request(`${schedulePath}?choir=${otherChoir}`, { cookie })).status).toBe(403)
    expect((await editor(extra)).status).toBe(200)
    for (const id of [other.id, sectional, mismatched]) expect((await editor(id)).status).toBe(404)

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
})

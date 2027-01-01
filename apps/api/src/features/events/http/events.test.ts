import { afterAll, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import { event } from "@/core/db/schema/events"
import { describeWithDatabase } from "@test/database"
import { createEventsTestDatabase, uniqueName } from "../test-support"
import { createEventsApi, firstDay } from "./test-support"

const database = await createEventsTestDatabase()

describeWithDatabase("managing Events over HTTP", database, (t) => {
  afterAll(() => t.drop())
  const { h, json, stored, form } = createEventsApi(t)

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
          { groupId: choir, voiceFamily: "", voiceCapability: "", pastGroupType: "", includesSitting: false },
          { groupId: "", voiceFamily: "B", voiceCapability: "", pastGroupType: "", includesSitting: false }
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
})

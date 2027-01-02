import { afterAll, expect, test } from "bun:test"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, organisationYearPeriod } from "@csk-hub/shared/core/org-structure"
import { eq } from "drizzle-orm"
import { event } from "@/core/db/schema/events"
import { group } from "@/core/db/schema/org-structure"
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

  test("the editor returns each target with blanks for what it leaves out", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const choir = await t.choir()
    const id = await stored(
      {
        targets: [{ groupId: choir }]
      },
      false
    )
    const editor = await h.request(`/api/v1/events/${id}/editor`, { cookie: admin.cookie })
    expect(editor.status).toBe(200)
    expect(await json(editor)).toMatchObject({
      values: {
        targets: [{ groupId: choir, voiceCapability: "", pastGroupType: "", includesSitting: false }]
      }
    })
  })

  test("an organiser manages only the Events of the Groups they organise for; an Admin manages every Event", async () => {
    const organiser = await h.signedIn()
    const gigGroup = await t.group("gig-group")
    const otherGroup = await t.group("gig-group")
    await t.representative(organiser.member.id, gigGroup)
    const admin = await h.signedIn({ role: "admin" })
    const foreign = await stored({ organiserGroupId: otherGroup })

    const options = await json(await h.request("/api/v1/events/form-options", { cookie: organiser.cookie }))
    expect(options.organiserGroupIds).toEqual([gigGroup])
    expect((options.users as { email: unknown }[]).every((entry) => entry.email === null)).toBe(true)

    const denied = await h.request("/api/v1/events", {
      cookie: organiser.cookie,
      body: form({ organiserGroupId: otherGroup })
    })
    expect(denied.status).toBe(403)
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
    expect(managed.permissions).toEqual({
      hasOwnEvents: true,
      createOfficial: [],
      administer: false,
      scheduleRehearsals: false
    })
    const all = await json(await h.request("/api/v1/events/managed?scope=all", { cookie: admin.cookie }))
    expect((all.items as { id: string }[]).map((item) => item.id)).toEqual(expect.arrayContaining([id, foreign]))
    expect(all.permissions).toMatchObject({ administer: true, scheduleRehearsals: true })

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
      body: form({ type: "Other", participationMode: "ResponseRequired" })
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
    expect(editor.impact).toEqual({ comments: 0, responses: 1, registrations: 0, attendance: 0 })
    expect(await json(await h.request(`/api/v1/events/${id}/responses`, { cookie: admin.cookie }))).toMatchObject({
      counts: { Yes: 1, No: 0, Maybe: 0 },
      responses: [{ userId: singer.member.id, answer: "Yes", late: false }]
    })

    const blank = await h.request(`/api/v1/events/${id}`, {
      method: "PUT",
      cookie: admin.cookie,
      body: form({ type: "Other", title: "  ", participationMode: "ResponseRequired" })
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
      body: form({ type: "Other", participationMode: "None" })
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

  test("any member organises an Event as themselves, and can hand it to a Group or take it back", async () => {
    const author = await h.signedIn()
    const other = await h.signedIn()
    const gigGroup = await t.group("gig-group")
    await t.representative(author.member.id, gigGroup)
    const created = await h.request("/api/v1/events", { cookie: author.cookie, body: form() })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const organisers = async () => {
      const [row] = await t.db.select().from(event).where(eq(event.id, id))
      return [row?.organiserGroupId, row?.createdBy]
    }
    const save = (cookie: string, overrides: Record<string, unknown> = {}) =>
      h.request(`/api/v1/events/${id}`, { method: "PUT", cookie, body: form(overrides) })
    const mine = async (cookie: string) =>
      ((await json(await h.request("/api/v1/events/managed", { cookie }))).items as { id: string }[]).map(
        (row) => row.id
      )

    expect(await organisers()).toEqual([null, author.member.id])
    expect(await mine(author.cookie)).toEqual([id])
    expect(await mine(other.cookie)).toEqual([])
    expect((await save(other.cookie)).status).toBe(403)
    expect((await h.request(`/api/v1/events/${id}/editor`, { cookie: other.cookie })).status).toBe(404)

    // An Admin who corrects it doesn't become its organiser.
    const admin = await h.signedIn({ role: "admin" })
    expect((await save(admin.cookie)).status).toBe(204)
    expect(await organisers()).toEqual([null, author.member.id])

    expect((await save(author.cookie, { organiserGroupId: gigGroup })).status).toBe(204)
    expect(await organisers()).toEqual([gigGroup, author.member.id])
    expect((await save(author.cookie)).status).toBe(204)
    expect(await organisers()).toEqual([null, author.member.id])
  })

  test("an everyday Event is only for Groups its organiser may address, as a Post is", async () => {
    const singer = await h.signedIn()
    const colleague = await h.signedIn()
    const kk = await t.choir()
    const mk = await t.choir()
    const ownSection = await t.group("section", kk)
    const otherSection = await t.group("section", mk)
    const committee = await t.group("tour-committee")
    const thisYear = organisationYearPeriod(currentOrganisationYear(stockholmToday()))
    await t.member(singer.member.id, kk)
    for (const { member } of [singer, colleague]) await t.member(member.id, committee, thisYear)
    const createFor = (groupId: string, overrides: Record<string, unknown> = {}) =>
      h.request("/api/v1/events", {
        cookie: singer.cookie,
        body: form({ audienceAll: false, targets: [{ groupId }], ...overrides })
      })
    const permissions = async () =>
      (await json(await h.request("/api/v1/events", { cookie: singer.cookie }))).permissions

    expect(await permissions()).toMatchObject({ hasOwnEvents: false })
    for (const allowed of [kk, ownSection]) expect((await createFor(allowed)).status).toBe(201)
    for (const refused of [mk, otherSection]) expect((await createFor(refused)).status).toBe(403)
    expect(await permissions()).toMatchObject({ hasOwnEvents: true })

    // A CSK-wide Group invites any whole Choir, but not its Sections.
    expect((await createFor(otherSection, { organiserGroupId: committee })).status).toBe(403)
    const created = await createFor(mk, { organiserGroupId: committee })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const save = (cookie: string, organiserGroupId?: string) =>
      h.request(`/api/v1/events/${id}`, {
        method: "PUT",
        cookie,
        body: form({ organiserGroupId, audienceAll: false, targets: [{ groupId: mk }] })
      })
    expect((await save(singer.cookie, committee)).status).toBe(204)
    expect((await save(singer.cookie)).status).toBe(403)

    // Only its creator can take the Group off, as the Event would then be theirs.
    const own = (await (await createFor(kk, { organiserGroupId: committee })).json()) as { id: string }
    const takeOff = (cookie: string) => h.request(`/api/v1/events/${own.id}`, { method: "PUT", cookie, body: form() })
    expect((await takeOff(colleague.cookie)).status).toBe(403)
    expect((await takeOff(singer.cookie)).status).toBe(204)
  })

  test("official types are refused to others, and a responsible committee finds them on its own page", async () => {
    const webmaster = await h.signedIn()
    const gigmastare = await h.signedIn()
    const webTeam = await t.group("web-team")
    const committee = await t.group("gig-committee")
    const thisYear = organisationYearPeriod(currentOrganisationYear(stockholmToday()))
    await t.member(webmaster.member.id, webTeam, thisYear)
    await t.member(gigmastare.member.id, committee, thisYear)
    const create = (cookie: string, organiserGroupId: string, type: string) =>
      h.request("/api/v1/events", { cookie, body: form({ type, organiserGroupId }) })

    expect((await create(webmaster.cookie, webTeam, "Gig")).status).toBe(403)
    expect((await create(webmaster.cookie, webTeam, "Rehearsal")).status).toBe(403)
    const everyday = await create(webmaster.cookie, webTeam, "Other")
    expect(everyday.status).toBe(201)
    const { id } = (await everyday.json()) as { id: string }
    const converted = await h.request(`/api/v1/events/${id}`, {
      method: "PUT",
      cookie: webmaster.cookie,
      body: form({ type: "Gig", organiserGroupId: webTeam })
    })
    expect(converted.status).toBe(403)

    const gig = await create(gigmastare.cookie, committee, "Gig")
    expect(gig.status).toBe(201)
    const { id: gigId } = (await gig.json()) as { id: string }
    const admin = await h.signedIn({ role: "admin" })
    const gigsOf = async (cookie: string) => {
      const page = await json(await h.request("/api/v1/events/managed?type=Gig&scope=responsible", { cookie }))
      return (page.items as { id: string }[]).map((item) => item.id)
    }
    expect(await gigsOf(gigmastare.cookie)).toEqual([gigId])
    // A Draft stays with those who organise it.
    expect(await gigsOf(admin.cookie)).not.toContain(gigId)
    await h.request(`/api/v1/events/${gigId}/status`, { cookie: gigmastare.cookie, body: { status: "Published" } })
    expect(await gigsOf(admin.cookie)).toContain(gigId)
  })

  test("Admin event forms and commands enforce eligible official organiser identities", async () => {
    const admin = await h.signedIn({ role: "admin" })
    const choir = await t.choir()
    const board = await t.board()
    const other = await t.group("other")
    const [existingGigCommittee] = await t.db
      .select({ id: group.id })
      .from(group)
      .where(eq(group.type, "gig-committee"))
    const [existingWebTeam] = await t.db.select({ id: group.id }).from(group).where(eq(group.type, "web-team"))
    const gigCommittee = existingGigCommittee?.id ?? (await t.group("gig-committee"))
    const concertCommittee = await t.group("concert-committee")
    const unrelated = existingWebTeam?.id ?? (await t.group("web-team"))
    const options = await json(await h.request("/api/v1/events/form-options", { cookie: admin.cookie }))
    const official = options.officialOrganiserGroupIds as Record<string, string[]>
    expect(official.Concert).toContain(choir)
    expect(official.Concert).toContain(concertCommittee)
    expect(official.Gig).toContain(choir)
    expect(official.Gig).toContain(gigCommittee)
    expect(official.Rephelg).toContain(choir)
    expect(official.Rephelg).toContain(other)
    expect(official.Rephelg).not.toContain(board)
    expect(official.Körmöte).toEqual([board])
    for (const ids of Object.values(official)) expect(ids).not.toContain(unrelated)

    const create = (type: string, organiserGroupId: string) =>
      h.request("/api/v1/events", {
        cookie: admin.cookie,
        body: form({ type, organiserGroupId, ...(organiserGroupId === choir ? { targets: [{ groupId: choir }] } : {}) })
      })
    for (const type of ["Concert", "Gig", "Körmöte", "Social", "Rehearsal", "Rephelg"])
      expect((await create(type, unrelated)).status).toBe(403)
    expect((await create("Rephelg", board)).status).toBe(403)
    expect((await create("Körmöte", choir)).status).toBe(403)
    expect((await create("Gig", choir)).status).toBe(201)
    expect((await create("Rephelg", other)).status).toBe(201)

    const created = await create("Other", unrelated)
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    const save = (type: string, organiserGroupId: string) =>
      h.request(`/api/v1/events/${id}`, { method: "PUT", cookie: admin.cookie, body: form({ type, organiserGroupId }) })
    expect((await save("Concert", unrelated)).status).toBe(403)
    expect((await save("Körmöte", choir)).status).toBe(403)
    expect((await save("Gig", gigCommittee)).status).toBe(204)
    expect((await save("Gig", unrelated)).status).toBe(403)
  })

  test("a Dirigent creates and edits only their own Choir's Rephelg and official Rehearsal", async () => {
    const choir = await t.choir()
    const chair = await h.signedIn()
    const conductor = await h.signedIn()
    await t.representative(chair.member.id, await t.board())
    await t.representative(conductor.member.id, choir)
    const body = form({
      type: "Rephelg",
      organiserGroupId: choir,
      audienceAll: false,
      targets: [{ groupId: choir }],
      participationMode: "Registration"
    })

    const otherChoir = await t.choir()
    const create = (type: string, organiserGroupId: string, targetGroupId: string) =>
      h.request("/api/v1/events", {
        cookie: conductor.cookie,
        body: form({ type, organiserGroupId, targets: [{ groupId: targetGroupId }] })
      })
    for (const type of ["Rehearsal", "Rephelg"]) {
      expect((await create(type, choir, choir)).status).toBe(201)
      expect((await create(type, otherChoir, otherChoir)).status).toBe(403)
      expect((await create(type, choir, otherChoir)).status).toBe(403)
    }
    const choices = await json(await h.request("/api/v1/events/form-options", { cookie: conductor.cookie }))
    const official = choices.officialOrganiserGroupIds as Record<string, string[]>
    expect(official.Rehearsal).toEqual([choir])
    expect(official.Rephelg).toEqual([choir])
    const created = await h.request("/api/v1/events", { cookie: chair.cookie, body })
    expect(created.status).toBe(201)
    const { id } = (await created.json()) as { id: string }
    for (const { cookie } of [chair, conductor]) {
      const page = await json(await h.request("/api/v1/events/managed?type=Rephelg&scope=responsible", { cookie }))
      expect((page.items as { id: string }[]).map((item) => item.id)).toContain(id)
      expect((await h.request(`/api/v1/events/${id}`, { method: "PUT", cookie, body })).status).toBe(204)
    }
  })
})

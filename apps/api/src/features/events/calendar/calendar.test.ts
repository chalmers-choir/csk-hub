import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { stockholmInstant } from "@csk-hub/shared/core/dates"
import type { OrgStructureResult } from "@csk-hub/shared/core/org-structure"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import {
  addDirectMembership,
  createChoir,
  createOrganisationGroup,
  leaveChoir,
  placeSinger
} from "@/features/org-structure"
import { eventAttendance } from "@/core/db/schema/events"
import { createEvent, type EventInput } from "../events"
import { changeEventStatus } from "../lifecycle"
import { respondToEvent } from "../responses"
import { createEventsTestDatabase, expectSuccess } from "../test-support"
import { decodeCalendarCursor } from "./cursor"
import { getEventPage } from "./event-page"
import { listUpcomingEvents } from "./upcoming"

// The calendar reads against a real database. The groups and Memberships come from the
// org-structure module's own commands, the Events from this module's, so both modules' rules hold.

const database = await createEventsTestDatabase()

const at = (value: string) => stockholmInstant(value) as Date
const NOW = at("2026-10-19T12:00")

function ok<T>(result: OrgStructureResult<T>): T {
  if (!result.success) throw new Error(`Expected success, got violation "${result.error}".`)
  return result.data
}

describe.skipIf(!database)("calendar reads", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())

  const groups: Record<string, string> = {}
  const users: Record<string, string> = {}

  beforeAll(async () => {
    const kk = ok(
      await createChoir(t.db, {
        name: "KK",
        sections: [{ voice: "S" }, { voice: "A" }, { voice: "T" }, { voice: "B" }]
      })
    )
    const mk = ok(
      await createChoir(t.db, {
        name: "MK",
        sections: [{ voice: "T1" }, { voice: "T2" }, { voice: "B1" }, { voice: "B2" }]
      })
    )
    groups.KK = kk.choirId
    groups.MK = mk.choirId
    for (const section of [...kk.sections, ...mk.sections]) groups[section.name] = section.id
    groups.Alumnikväll = ok(await createOrganisationGroup(t.db, { name: "Alumnikväll", type: GroupType.GigGroup })).id
    groups.Gigmästeri = ok(
      await createOrganisationGroup(t.db, { type: GroupType.GigCommittee, organisationYear: 2026 })
    ).id

    // Olof sings B1 in KK, Maja S2 in KK, Erik B2 in MK and plays the gig; Lucas left KK last week,
    // Sara joins MK next month, and Admin belongs to no group at all.
    for (const name of ["Olof", "Maja", "Erik", "Lucas", "Sara", "Admin"]) users[name] = await t.user(name)
    const place = (name: string, choir: string, voice: "B1" | "B2" | "S2" | "T1", startDate = "2025-08-20") =>
      placeSinger(t.db, { userId: users[name] as string, choirId: groups[choir] as string, voice, startDate })
    ok(await place("Olof", "KK", "B1"))
    ok(await place("Maja", "KK", "S2"))
    ok(await place("Erik", "MK", "B2"))
    ok(
      await addDirectMembership(t.db, {
        userId: users.Erik as string,
        groupId: groups.Alumnikväll as string,
        voice: "B2",
        startDate: "2026-09-01"
      })
    )
    ok(await place("Lucas", "KK", "B1", "2023-08-20"))
    ok(await leaveChoir(t.db, { userId: users.Lucas as string, choirId: groups.KK as string, endDate: "2026-10-16" }))
    ok(await place("Sara", "MK", "T1", "2026-11-01"))
  })

  async function event(input: Partial<EventInput> & { title: string }, status: "Draft" | "Published" | "Cancelled") {
    const { id } = expectSuccess(
      await createEvent(t.db, {
        type: "Meeting",
        schedule: { allDay: false, startsAt: at("2026-10-21T18:00"), endsAt: at("2026-10-21T21:00") },
        createdBy: null,
        ...input
      })
    )
    if (status !== "Draft") expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Published" }))
    if (status === "Cancelled") expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Cancelled" }))
    return id
  }

  const titlesFor = async (name: string, now = NOW) =>
    (await listUpcomingEvents(t.db, { userId: users[name] as string, isAdmin: false }, { now })).events.map(
      ({ title }) => title
    )

  describe("listUpcomingEvents", () => {
    const ids: Record<string, string> = {}

    beforeAll(async () => {
      const kkTarget = { groupId: groups.KK as string, voiceFamily: null }
      ids.past = await event(
        {
          title: "Past rehearsal",
          type: "Rehearsal",
          schedule: { allDay: false, startsAt: at("2026-10-14T18:00"), endsAt: at("2026-10-14T21:00") },
          targets: [kkTarget]
        },
        "Published"
      )
      ids.ongoing = await event(
        {
          title: "Rephelg",
          type: "Rephelg",
          schedule: { allDay: true, firstDay: "2026-10-18", lastDay: "2026-10-19" },
          targets: [kkTarget]
        },
        "Published"
      )
      ids.extra = await event(
        {
          title: "Extra rehearsal",
          type: "Rehearsal",
          schedule: { allDay: false, startsAt: at("2026-10-24T10:00"), endsAt: at("2026-10-24T16:00") },
          targets: [kkTarget]
        },
        "Cancelled"
      )
      ids.draft = await event({ title: "Julkonsert", type: "Concert", targets: [kkTarget] }, "Draft")
      ids.sectional = await event(
        {
          title: "Bass sectional",
          type: "Rehearsal",
          schedule: { allDay: false, startsAt: at("2026-10-22T18:00"), endsAt: at("2026-10-22T20:00") },
          targets: [{ groupId: null, voiceFamily: "B" }]
        },
        "Published"
      )
      ids.gig = await event(
        {
          title: "Alumnikväll",
          type: "Gig",
          schedule: { allDay: false, startsAt: at("2026-11-14T17:00"), endsAt: at("2026-11-14T19:00") },
          targets: [{ groupId: groups.Alumnikväll as string, voiceFamily: null }]
        },
        "Published"
      )
      ids.korMote = await event(
        {
          title: "Körmöte",
          type: "Körmöte",
          schedule: { allDay: false, startsAt: at("2026-11-04T18:30"), endsAt: at("2026-11-04T20:00") }
        },
        "Published"
      )
    })

    test("lists the User's upcoming Published and Cancelled Events, ongoing ones first, never a Draft", async () => {
      expect(await titlesFor("Olof")).toEqual(["Rephelg", "Bass sectional", "Extra rehearsal", "Körmöte"])
      expect(await titlesFor("Maja")).toEqual(["Rephelg", "Extra rehearsal", "Körmöte"])
      expect(await titlesFor("Erik")).toEqual(["Bass sectional", "Körmöte", "Alumnikväll"])
    })

    test("an Event drops out once it has ended", async () => {
      expect(await titlesFor("Olof", at("2026-10-14T20:00"))).toContain("Past rehearsal")
      expect(await titlesFor("Olof", at("2026-10-20"))).not.toContain("Rephelg")
    })

    test("scheduled departure preserves access before its boundary and history after Event start", async () => {
      // Lucas left KK on 16 October: the Rehearsal on the 14th was his, the Rephelg from the 18th is not.
      expect(await titlesFor("Lucas", at("2026-10-01"))).toEqual(["Past rehearsal", "Körmöte"])
      expect(await titlesFor("Lucas", at("2026-10-14T20:00"))).toEqual(["Past rehearsal", "Körmöte"])
      expect(await titlesFor("Lucas")).toEqual(["Körmöte"])
    })

    test("someone in no Choir still sees the Events for everyone", async () => {
      expect(await titlesFor("Admin")).toEqual(["Körmöte"])
      // Sara is in no Choir until 1 November, so the sectional before it is not hers.
      expect(await titlesFor("Sara")).toEqual(["Körmöte"])
    })

    test("labels Rehearsals by their derived kind, and other Events not at all", async () => {
      const { events } = await listUpcomingEvents(t.db, { userId: users.Olof as string, isAdmin: false }, { now: NOW })
      expect(events.map(({ title, rehearsalKind, status }) => [title, rehearsalKind, status])).toEqual([
        ["Rephelg", null, "Published"],
        ["Bass sectional", "SectionalRehearsal", "Published"],
        ["Extra rehearsal", "ExtraRehearsal", "Cancelled"],
        ["Körmöte", null, "Published"]
      ])
    })

    test("only one whole-choir rehearsal exposes a choir name, and only to existing viewers", async () => {
      const multi = await event(
        {
          title: "Multiple choirs",
          type: "Rehearsal",
          targets: [
            { groupId: groups.KK as string, voiceFamily: null },
            { groupId: groups.MK as string, voiceFamily: null }
          ]
        },
        "Published"
      )
      const mixed = await event(
        {
          title: "Choir plus basses",
          type: "Rehearsal",
          targets: [
            { groupId: groups.KK as string, voiceFamily: null },
            { groupId: null, voiceFamily: "B" }
          ]
        },
        "Published"
      )
      const sectional = await event(
        {
          title: "KK basses only",
          type: "Rehearsal",
          targets: [{ groupId: groups.KK as string, voiceFamily: "B" }]
        },
        "Published"
      )
      const { events } = await listUpcomingEvents(t.db, { userId: users.Olof as string, isAdmin: false }, { now: NOW })
      const byId = new Map(events.map((row) => [row.id, row.rehearsalChoir]))
      expect(byId.get(ids.extra)).toBe("KK")
      for (const id of [ids.ongoing, ids.sectional, multi, mixed, sectional]) expect(byId.get(id)).toBeNull()
      const outsider = await listUpcomingEvents(t.db, { userId: users.Sara as string, isAdmin: false }, { now: NOW })
      expect(outsider.events.some(({ id }) => id === ids.extra)).toBe(false)
      const admin = await listUpcomingEvents(t.db, { userId: users.Admin as string, isAdmin: true }, { now: NOW })
      expect(admin.events.find(({ id }) => id === ids.extra)).toMatchObject({ rehearsalChoir: "KK", inAudience: false })
      expect(admin.events.find(({ id }) => id === ids.korMote)).toMatchObject({ inAudience: true })
    })
  })

  test("calendar pages preserve audience, filters, ties and older history in both directions", async () => {
    const userId = await t.user("Calendar pagination member")
    const choirId = groups.KK as string
    ok(await placeSinger(t.db, { userId, choirId, voice: "B1", startDate: "2026-09-01" }))
    for (const [when, day] of [
      ["recent", "2026-09-10"],
      ["upcoming", "2026-11-20"]
    ] as const) {
      const schedule = { allDay: false as const, startsAt: at(`${day}T18:00`), endsAt: at(`${day}T21:00`) }
      const targets = [{ groupId: choirId, voiceFamily: null }]
      const first = await event({ title: "Pagination A", type: "Concert", schedule, targets }, "Published")
      const second = await event({ title: "Pagination B", type: "Concert", schedule, targets }, "Published")
      await event(
        {
          title: "Pagination hidden",
          type: "Concert",
          schedule,
          targets: [{ groupId: groups.MK as string, voiceFamily: null }]
        },
        "Published"
      )
      await event({ title: "Pagination draft", type: "Concert", schedule, targets }, "Draft")
      await event({ title: "Pagination different type", type: "Meeting", schedule, targets }, "Published")
      const page1 = await listUpcomingEvents(
        t.db,
        { userId, isAdmin: false },
        { now: NOW, when, type: "Concert", limit: 1 }
      )
      expect(page1.events.map(({ id }) => id)).toEqual([first])
      expect(page1.nextCursor).not.toBeNull()
      const after = decodeCalendarCursor(page1.nextCursor as string)
      expect(after).not.toBeNull()
      const page2 = await listUpcomingEvents(
        t.db,
        { userId, isAdmin: false },
        { now: NOW, when, type: "Concert", limit: 1, after }
      )
      expect(page2.events.map(({ id }) => id)).toEqual([second])
      expect(page2.nextCursor).toBeNull()
    }
    expect(decodeCalendarCursor("not-a-cursor")).toBeNull()
  })

  test("only recently ended required events with missing attendance and historical audience membership prompt a report", async () => {
    const userId = await t.user("Recently joined")
    const oldMember = await t.user("Long-time member")
    const choirId = groups.KK as string
    ok(await placeSinger(t.db, { userId, choirId, voice: "B1", startDate: "2026-10-16" }))
    ok(await placeSinger(t.db, { userId: oldMember, choirId, voice: "S2", startDate: "2026-09-01" }))
    const past = (
      title: string,
      date: string,
      mode: EventInput["participationMode"] = "ResponseRequiredStrict",
      status: "Published" | "Cancelled" = "Published"
    ) =>
      event(
        {
          title,
          type: "Rehearsal",
          participationMode: mode,
          targets: [{ groupId: choirId, voiceFamily: null }],
          schedule: { allDay: false, startsAt: at(`${date}T18:00`), endsAt: at(`${date}T21:00`) }
        },
        status
      )
    const beforeJoining = await past("Before joining", "2026-10-15")
    const afterJoining = await past("After joining", "2026-10-17")
    const optional = await past("Optional attendance", "2026-10-17", "ResponseRequired")
    const cancelled = await past("Cancelled rehearsal", "2026-10-17", "ResponseRequiredStrict", "Cancelled")
    const expired = await past("Old rehearsal", "2026-10-10")
    const pending = async (member: string, isAdmin = false) =>
      (await listUpcomingEvents(t.db, { userId: member, isAdmin }, { now: NOW })).pendingAttendance.map(({ id }) => id)
    expect(await pending(userId)).toEqual([afterJoining])
    expect(await pending(userId, true)).toEqual([afterJoining])
    expect(await pending(oldMember)).toContain(beforeJoining)
    expect(await pending(oldMember)).toContain(afterJoining)
    for (const id of [optional, cancelled, expired]) expect(await pending(oldMember)).not.toContain(id)
    expect(await pending(users.Admin as string, true)).not.toContain(afterJoining)
    // An RSVP never constitutes actual attendance.
    expectSuccess(
      await respondToEvent(t.db, {
        eventId: afterJoining,
        userId,
        response: { answer: "Yes" },
        now: at("2026-10-17T10:00")
      })
    )
    expect(await pending(userId)).toEqual([afterJoining])
    await t.db.insert(eventAttendance).values({ eventId: afterJoining, userId, status: "Present", recordedBy: userId })
    expect(await pending(userId)).toEqual([])
    await t.db
      .insert(eventAttendance)
      .values({ eventId: beforeJoining, userId: oldMember, status: "Excused", recordedBy: users.Admin as string })
    expect(await pending(oldMember)).not.toContain(beforeJoining)
    expect(
      (await listUpcomingEvents(t.db, { userId, isAdmin: false }, { now: NOW })).events.map(({ id }) => id)
    ).not.toContain(afterJoining)
  })

  describe("getEventPage", () => {
    let gigId: string
    let draftId: string
    let socialId: string

    beforeAll(async () => {
      const responsible = users.Olof as string
      gigId = await event(
        {
          title: "Gig page",
          type: "Gig",
          locationText: "Kårhuset, the big hall",
          organiserGroupId: groups.Gigmästeri as string,
          callTime: at("2026-10-21T16:30"),
          gig: { responsibleUserId: responsible, contactName: "Eva Berg", contactDetails: "eva.berg@example.com" },
          targets: [{ groupId: groups.KK as string, voiceFamily: "B" }],
          details: [
            { label: "Dress code", value: "Kavaj" },
            { label: "Bring", value: "Music folder" }
          ]
        },
        "Published"
      )
      draftId = await event(
        { title: "Draft page", targets: [{ groupId: groups.KK as string, voiceFamily: null }] },
        "Draft"
      )
      socialId = await event(
        { title: "Sittning", type: "Social", social: { costInfo: "200 kr incl. food" } },
        "Cancelled"
      )
    })

    const viewer = (name: string, isAdmin = false) => ({ userId: users[name] as string, isAdmin })

    test("shows the Event to its Audience, without the Gig's external contact", async () => {
      const page = await getEventPage(t.db, gigId, viewer("Olof"))
      expect(page).toMatchObject({
        title: "Gig page",
        type: "Gig",
        rehearsalKind: null,
        status: "Published",
        locationText: "Kårhuset, the big hall",
        location: null,
        organiserGroup: { type: "gig-committee", name: null, organisationYear: expect.any(Number) },
        responsibleName: "Olof",
        leaderName: null,
        costInfo: null,
        details: [
          { label: "Dress code", value: "Kavaj" },
          { label: "Bring", value: "Music folder" }
        ],
        targets: [{ group: expect.objectContaining({ type: "choir", name: "KK" }), voiceFamily: "B" }]
      })
      expect(page?.callTime?.toISOString()).toBe(at("2026-10-21T16:30").toISOString())
      expect(JSON.stringify(page)).not.toContain("Eva Berg")
      expect(JSON.stringify(page)).not.toContain("eva.berg@example.com")
    })

    test("is not found outside the Audience, exactly like a missing Event, except for Admins", async () => {
      expect(await getEventPage(t.db, gigId, viewer("Maja"))).toBeNull()
      expect(await getEventPage(t.db, crypto.randomUUID(), viewer("Maja"))).toBeNull()
      expect(await getEventPage(t.db, "not-an-id", viewer("Maja"))).toBeNull()
      expect(await getEventPage(t.db, gigId, viewer("Admin", true))).not.toBeNull()
    })

    test("a Draft is not found by anyone, its Audience and Admins included", async () => {
      expect(await getEventPage(t.db, draftId, viewer("Olof"))).toBeNull()
      expect(await getEventPage(t.db, draftId, viewer("Admin", true))).toBeNull()
    })

    test("a Cancelled Social shows its status and cost to everyone", async () => {
      expect(await getEventPage(t.db, socialId, viewer("Maja"))).toMatchObject({
        status: "Cancelled",
        costInfo: "200 kr incl. food",
        targets: []
      })
      expect(await getEventPage(t.db, socialId, viewer("Sara"))).not.toBeNull()
    })
  })

  describe("Responses", () => {
    let eventId: string
    const respondBy = at("2026-10-18T23:59")

    beforeAll(async () => {
      // KK's Audience on the 28th is Olof and Maja: Lucas left on the 16th.
      eventId = await event(
        {
          title: "Körmöte for KK",
          type: "Körmöte",
          participationMode: "ResponseRequired",
          respondBy,
          schedule: { allDay: false, startsAt: at("2026-10-28T18:30"), endsAt: at("2026-10-28T20:00") },
          targets: [{ groupId: groups.KK as string, voiceFamily: null }]
        },
        "Published"
      )
      expectSuccess(
        await respondToEvent(t.db, {
          userId: users.Maja as string,
          eventId,
          response: { answer: "No", comment: "Private note", reasonText: "Secret reason" },
          now: NOW
        })
      )
    })

    test("the Event page only shows attending names, never other answers, comments or reasons", async () => {
      const page = await getEventPage(t.db, eventId, { userId: users.Olof as string, isAdmin: false }, NOW)
      expect(page?.responses).toMatchObject({
        mode: "ResponseRequired",
        canRespond: true,
        own: null,
        summary: { attending: [] }
      })
      expect(JSON.stringify(page)).not.toContain("Private note")
      expect(JSON.stringify(page)).not.toContain("Secret reason")

      const own = await getEventPage(t.db, eventId, { userId: users.Maja as string, isAdmin: false }, NOW)
      expect(own?.responses?.own).toEqual({
        answer: "No",
        comment: "Private note",
        absenceReasonId: null,
        reasonText: "Secret reason",
        respondedAt: NOW,
        late: true
      })
      // An Admin outside the Audience sees the answers but has none to give.
      const admin = await getEventPage(t.db, eventId, { userId: users.Admin as string, isAdmin: true }, NOW)
      expect(admin?.responses?.canRespond).toBe(false)
      expect(
        (await getEventPage(t.db, eventId, { userId: users.Olof as string, isAdmin: false }, at("2026-10-28T18:30")))
          ?.responses?.canRespond
      ).toBe(false)
    })

    test("the Rehearsal audience sees attending names and voices", async () => {
      const rehearsalId = await event(
        {
          title: "KK rehearsal",
          type: "Rehearsal",
          schedule: { allDay: false, startsAt: at("2026-10-29T18:30"), endsAt: at("2026-10-29T21:00") },
          targets: [{ groupId: groups.KK as string, voiceFamily: null }]
        },
        "Published"
      )
      expectSuccess(
        await respondToEvent(t.db, {
          userId: users.Maja as string,
          eventId: rehearsalId,
          response: { answer: "Yes" },
          now: NOW
        })
      )

      const singer = await getEventPage(t.db, rehearsalId, { userId: users.Olof as string, isAdmin: false }, NOW)
      expect(singer?.responses).toMatchObject({
        canRespond: true,
        summary: { groupByVoice: true, attending: [{ name: "Maja", voice: "S2" }] }
      })

      const admin = await getEventPage(t.db, rehearsalId, { userId: users.Admin as string, isAdmin: true }, NOW)
      expect(admin?.responses?.summary).toEqual({ groupByVoice: true, attending: [{ name: "Maja", voice: "S2" }] })
      expect(await getEventPage(t.db, rehearsalId, { userId: users.Erik as string, isAdmin: false }, NOW)).toBeNull()
    })

    test("the list shows each User's own status, and none on Events that take no Responses", async () => {
      const statusOf = async (name: string) =>
        (await listUpcomingEvents(t.db, { userId: users[name] as string, isAdmin: false }, { now: NOW })).events.map(
          ({ title, response }) => [title, response]
        )
      expect(await statusOf("Maja")).toContainEqual(["Körmöte for KK", { answer: "No", respondBy }])
      expect(await statusOf("Olof")).toContainEqual(["Körmöte for KK", { answer: null, respondBy }])
      // A Cancelled Event takes no answers, so it shows no status.
      expect(await statusOf("Olof")).toContainEqual(["Extra rehearsal", null])
    })
  })
})

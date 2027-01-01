import { afterAll, describe, expect, test } from "bun:test"
import { stockholmDate, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear } from "@csk-hub/shared/core/org-structure"
import { EVENT_TYPES, type EventType, type ParticipationMode } from "@csk-hub/shared/features/events/model"
import { asc, eq } from "drizzle-orm"
import {
  event,
  eventDetail,
  eventResponse,
  eventTarget,
  eventTargetColumns,
  gig,
  location,
  rehearsal,
  socialEvent
} from "@/core/db/schema/events"
import { createEvent, type EventInput, updateEvent } from "./events"
import { changeEventStatus } from "./lifecycle"
import { archiveLocation, createLocation } from "./locations"
import { createEventsTestDatabase, eventInput, expectSuccess, uniqueName } from "./test-support"

const database = await createEventsTestDatabase()

describe.skipIf(!database)("Events commands", () => {
  const t = database as NonNullable<typeof database>
  afterAll(() => t.drop())

  async function eventRow(id: string) {
    const [row] = await t.db.select().from(event).where(eq(event.id, id))
    if (!row) throw new Error("No such Event.")
    return row
  }

  async function extensionsOf(id: string) {
    const [rehearsals, gigs, socials] = await Promise.all([
      t.db.select().from(rehearsal).where(eq(rehearsal.eventId, id)),
      t.db.select().from(gig).where(eq(gig.eventId, id)),
      t.db.select().from(socialEvent).where(eq(socialEvent.eventId, id))
    ])
    return { rehearsals, gigs, socials }
  }

  async function newLocation() {
    return expectSuccess(await createLocation(t.db, { name: uniqueName("Hall") })).id
  }

  describe("createEvent", () => {
    test("creates a Draft of every type, with an extension row exactly for Rehearsal, Gig and Social", async () => {
      const creator = await t.user("Admin")
      for (const type of EVENT_TYPES) {
        const { id } = expectSuccess(await createEvent(t.db, { ...eventInput({ type }), createdBy: creator }))
        expect(await eventRow(id)).toMatchObject({ type, status: "Draft", createdBy: creator })
        const { rehearsals, gigs, socials } = await extensionsOf(id)
        expect([rehearsals.length, gigs.length, socials.length]).toEqual([
          type === "Rehearsal" ? 1 : 0,
          type === "Gig" ? 1 : 0,
          type === "Social" ? 1 : 0
        ])
      }
    })

    test("defaults the Participation mode by type, and keeps an override", async () => {
      const defaults: [EventType, ParticipationMode][] = [
        ["Rehearsal", "ResponseRequiredStrict"],
        ["Concert", "ResponseRequiredStrict"],
        ["Gig", "ResponseRequired"],
        ["Körmöte", "ResponseRequired"],
        ["Social", "Registration"],
        ["Rephelg", "Registration"],
        ["Booking", "None"],
        ["Meeting", "None"],
        ["Other", "None"]
      ]
      for (const [type, mode] of defaults) {
        const { id } = expectSuccess(await createEvent(t.db, { ...eventInput({ type }), createdBy: null }))
        expect((await eventRow(id)).participationMode).toBe(mode)
      }

      const { id } = expectSuccess(
        await createEvent(t.db, {
          ...eventInput({ type: "Rehearsal", participationMode: "ResponseRequired" }),
          createdBy: null
        })
      )
      expect((await eventRow(id)).participationMode).toBe("ResponseRequired")
    })

    test("writes the extension fields of the type", async () => {
      const [leader, responsible] = [await t.user("Olof"), await t.user("Olof")]
      const rehearsalId = expectSuccess(
        await createEvent(t.db, {
          ...eventInput({ type: "Rehearsal", rehearsal: { leaderUserId: leader } }),
          createdBy: null
        })
      ).id
      expect((await extensionsOf(rehearsalId)).rehearsals).toEqual([
        { eventId: rehearsalId, type: "Rehearsal", leaderUserId: leader }
      ])

      const gigId = expectSuccess(
        await createEvent(t.db, {
          ...eventInput({
            type: "Gig",
            gig: { responsibleUserId: responsible, contactName: " Eva Berg ", contactDetails: "" }
          }),
          createdBy: null
        })
      ).id
      expect((await extensionsOf(gigId)).gigs).toEqual([
        { eventId: gigId, type: "Gig", responsibleUserId: responsible, contactName: "Eva Berg", contactDetails: null }
      ])

      const socialId = expectSuccess(
        await createEvent(t.db, {
          ...eventInput({ type: "Social", social: { costInfo: "200 kr incl. food" } }),
          createdBy: null
        })
      ).id
      expect((await extensionsOf(socialId)).socials).toEqual([
        { eventId: socialId, type: "Social", costInfo: "200 kr incl. food" }
      ])
    })

    test("refuses a leader or responsible User who does not exist", async () => {
      expect(
        await createEvent(t.db, {
          ...eventInput({ type: "Rehearsal", rehearsal: { leaderUserId: "nobody" } }),
          createdBy: null
        })
      ).toEqual({ success: false, error: "user-not-found" })
    })

    test("stores an all-day Event from 00:00 on the first day to 00:00 after the last, in Stockholm", async () => {
      const { id } = expectSuccess(
        await createEvent(t.db, {
          ...eventInput({ schedule: { allDay: true, firstDay: "2026-12-24", lastDay: "2026-12-25" } }),
          createdBy: null
        })
      )
      const row = await eventRow(id)
      expect(row.allDay).toBe(true)
      expect(row.startsAt.toISOString()).toBe("2026-12-23T23:00:00.000Z")
      expect(row.endsAt.toISOString()).toBe("2026-12-25T23:00:00.000Z")
      expect([stockholmDate(row.startsAt), stockholmDate(row.endsAt)]).toEqual(["2026-12-24", "2026-12-26"])
    })

    test("stores the description through the Events document schema, and an empty one as null", async () => {
      const paragraph = (text: string, marks?: { type: string; attrs?: object }[]) => ({
        type: "paragraph",
        content: [{ type: "text", text, ...(marks ? { marks } : {}) }]
      })
      const description = {
        type: "doc",
        content: [
          paragraph("Bring water", [{ type: "bold" }, { type: "strike" }]),
          paragraph("Map", [{ type: "link", attrs: { href: "javascript:alert(1)" } }])
        ]
      }
      const { id } = expectSuccess(await createEvent(t.db, { ...eventInput({ description }), createdBy: null }))
      // What the Events schema does not know is dropped, and the words stay.
      expect((await eventRow(id)).description).toEqual({
        type: "doc",
        content: [paragraph("Bring water", [{ type: "bold" }]), paragraph("Map")]
      })

      const empty = { type: "doc", content: [{ type: "paragraph" }] }
      const blank = expectSuccess(await createEvent(t.db, { ...eventInput({ description: empty }), createdBy: null }))
      expect((await eventRow(blank.id)).description).toBeNull()
    })

    test("refuses a description with words the Events schema cannot hold, rather than losing them", async () => {
      // Events allow no headings, and a heading's words cannot stand loose in the document.
      const description = {
        type: "doc",
        content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Programme" }] }]
      }
      expect(await createEvent(t.db, { ...eventInput({ description }), createdBy: null })).toEqual({
        success: false,
        error: "description-invalid"
      })
    })

    test("passes every timing rule the database checks through as a typed violation", async () => {
      const startsAt = new Date("2026-11-03T17:00:00Z")
      const timed = (endsAt: Date) => ({ allDay: false as const, startsAt, endsAt })
      const later = new Date("2026-11-03T18:00:00Z")

      expect(await createEvent(t.db, { ...eventInput({ schedule: timed(startsAt) }), createdBy: null })).toEqual({
        success: false,
        error: "ends-before-start"
      })
      expect(
        await createEvent(t.db, {
          ...eventInput({ schedule: { allDay: true, firstDay: "2026-12-25", lastDay: "2026-12-23" } }),
          createdBy: null
        })
      ).toEqual({ success: false, error: "ends-before-start" })
      expect(
        await createEvent(t.db, {
          ...eventInput({ schedule: { allDay: true, firstDay: "2026-02-30", lastDay: "2026-03-01" } }),
          createdBy: null
        })
      ).toEqual({ success: false, error: "invalid-date" })
      expect(await createEvent(t.db, { ...eventInput({ callTime: new Date(Number.NaN) }), createdBy: null })).toEqual({
        success: false,
        error: "invalid-date"
      })
      expect(await createEvent(t.db, { ...eventInput({ callTime: later }), createdBy: null })).toEqual({
        success: false,
        error: "call-time-after-start"
      })
      expect(
        await createEvent(t.db, {
          ...eventInput({ participationMode: "ResponseRequired", respondBy: later }),
          createdBy: null
        })
      ).toEqual({ success: false, error: "respond-by-after-start" })
      expect(
        await createEvent(t.db, {
          ...eventInput({ participationMode: "None", respondBy: new Date("2026-11-01T12:00:00Z") }),
          createdBy: null
        })
      ).toEqual({ success: false, error: "respond-by-without-participation" })
      expect(await createEvent(t.db, { ...eventInput({ title: "   " }), createdBy: null })).toEqual({
        success: false,
        error: "title-required"
      })
    })

    test("refuses an archived Location or Organiser group", async () => {
      const locationId = await newLocation()
      expectSuccess(await archiveLocation(t.db, locationId))
      expect(await createEvent(t.db, { ...eventInput({ locationId }), createdBy: null })).toEqual({
        success: false,
        error: "location-archived"
      })

      const board = await t.group("gig-group")
      await t.archiveGroup(board)
      expect(await createEvent(t.db, { ...eventInput({ organiserGroupId: board }), createdBy: null })).toEqual({
        success: false,
        error: "organiser-group-archived"
      })
      expect(
        await createEvent(t.db, { ...eventInput({ organiserGroupId: crypto.randomUUID() }), createdBy: null })
      ).toEqual({ success: false, error: "organiser-group-not-found" })
    })
  })

  test("takes this year's committee as organiser, and as a Target the one of the year the Event is in", async () => {
    const thisYear = currentOrganisationYear(stockholmToday())
    const lastYears = await t.group("web-team", null, thisYear - 1)
    const thisYears = await t.group("web-team", null, thisYear)
    const nextYears = await t.group("web-team", null, thisYear + 1)
    const inYear = (year: number) => ({ allDay: true as const, firstDay: `${year}-09-10`, lastDay: `${year}-09-10` })
    const create = (input: Partial<EventInput>) => createEvent(t.db, { ...eventInput(input), createdBy: null })

    for (const organiserGroupId of [lastYears, nextYears]) {
      expect(await create({ organiserGroupId })).toEqual({ success: false, error: "organiser-group-other-year" })
    }
    const { id: eventId } = expectSuccess(await create({ organiserGroupId: thisYears }))
    await t.db.update(event).set({ organiserGroupId: lastYears }).where(eq(event.id, eventId))
    expectSuccess(await updateEvent(t.db, { ...eventInput({ organiserGroupId: lastYears }), eventId }))

    const target = (groupId: string) => ({ targets: [{ groupId }] })
    expectSuccess(await create({ schedule: inYear(thisYear + 1), ...target(nextYears) }))
    // By then this year's are its pateter, but next year's committee has not begun this year.
    expectSuccess(await create({ schedule: inYear(thisYear + 1), ...target(thisYears) }))
    expect(await create({ schedule: inYear(thisYear), ...target(nextYears) })).toEqual({
      success: false,
      error: "target-group-other-year"
    })
  })

  test("is private when it is for a committee or its pateter, whatever visibility was asked for", async () => {
    const everyone = { active: true, passive: true, former: true, csk: true, choirs: [] }
    const saved = async (target: NonNullable<EventInput["targets"]>[number]) => {
      const input = eventInput({ targets: [target], visibility: everyone })
      const { id } = expectSuccess(await createEvent(t.db, { ...input, createdBy: null }))
      const [row] = await t.db.select().from(event).where(eq(event.id, id))
      return row
    }
    const committee = await t.group("other")
    const isPrivate = { visibility: { csk: false, choirs: [] } }
    expect(await saved({ groupId: committee })).toMatchObject(isPrivate)
    const allPastBoards = { groupId: null, pastGroupType: "board" as const, includesSitting: true }
    expect(await saved(allPastBoards)).toMatchObject(isPrivate)
    expect(await saved({ groupId: await t.choir() })).toMatchObject({ visibility: everyone })
  })

  describe("Targets", () => {
    test("express each typical shape: a Choir, a Section, a Voice capability, a gig group, pateter", async () => {
      const kk = await t.choir()
      const kkb = await t.group("section", kk)
      const gigGroup = await t.group("gig-group")
      const shapes = [
        { groupId: kk },
        { groupId: kkb },
        { voiceCapability: "B2" as const },
        { groupId: gigGroup },
        { pastGroupType: "board" as const, includesSitting: true }
      ]
      for (const shape of shapes) {
        const target = { groupId: null, voiceCapability: null, pastGroupType: null, includesSitting: false, ...shape }
        const { id } = expectSuccess(await createEvent(t.db, { ...eventInput({ targets: [target] }), createdBy: null }))
        const rows = await t.db.select(eventTargetColumns).from(eventTarget).where(eq(eventTarget.eventId, id))
        expect(rows).toEqual([target])
      }
    })

    test("are all of one kind, and never together with everyone in CSK", async () => {
      const choir = { groupId: await t.choir() }
      const section = { groupId: await t.group("section", choir.groupId) }
      const committees = [{ groupId: await t.group("other") }, { groupId: null, pastGroupType: "board" as const }]
      const create = (input: Partial<EventInput>) => createEvent(t.db, { ...eventInput(input), createdBy: null })
      const refused = { success: false, error: "target-kinds-mixed" } as const

      expectSuccess(await create({ targets: [choir, { groupId: await t.choir() }] }))
      expectSuccess(await create({ targets: committees }))
      expect(await create({ targets: [choir, section] })).toEqual(refused)
      expect(await create({ targets: [choir, { groupId: null, voiceCapability: "B2" }] })).toEqual(refused)
      expect(await create({ targets: [{ ...choir, voiceCapability: "B2" }] })).toEqual(refused)
      expect(await create({ targets: [choir], audienceAll: true })).toEqual(refused)
    })

    test("refuses an empty, duplicated or archived Target", async () => {
      const kk = await t.choir()
      expect(await createEvent(t.db, { ...eventInput({ targets: [{ groupId: null }] }), createdBy: null })).toEqual({
        success: false,
        error: "target-empty"
      })
      expect(
        await createEvent(t.db, {
          ...eventInput({
            targets: [{ groupId: kk }, { groupId: kk }]
          }),
          createdBy: null
        })
      ).toEqual({ success: false, error: "target-duplicate" })
      const forNobody = eventInput({ audienceAll: false, targets: [] })
      expect(await createEvent(t.db, { ...forNobody, createdBy: null })).toEqual({
        success: false,
        error: "audience-choice-required"
      })

      const archived = await t.group("gig-group")
      await t.archiveGroup(archived)
      expect(
        await createEvent(t.db, {
          ...eventInput({ targets: [{ groupId: archived }] }),
          createdBy: null
        })
      ).toEqual({ success: false, error: "target-group-archived" })
    })
  })

  describe("updateEvent", () => {
    test("turns a Rehearsal into a Gig, replacing the extension row", async () => {
      const leader = await t.user()
      const { id } = expectSuccess(
        await createEvent(t.db, {
          ...eventInput({ type: "Rehearsal", rehearsal: { leaderUserId: leader } }),
          createdBy: null
        })
      )
      expectSuccess(
        await updateEvent(t.db, {
          eventId: id,
          ...eventInput({ type: "Gig", gig: { contactName: "Eva Berg" }, rehearsal: { leaderUserId: leader } })
        })
      )
      expect((await eventRow(id)).type).toBe("Gig")
      const { rehearsals, gigs, socials } = await extensionsOf(id)
      expect(rehearsals).toEqual([])
      expect(socials).toEqual([])
      expect(gigs).toEqual([
        { eventId: id, type: "Gig", responsibleUserId: null, contactName: "Eva Berg", contactDetails: null }
      ])
    })

    test("leaves the Event as it was when the change is refused", async () => {
      const { id } = expectSuccess(await createEvent(t.db, { ...eventInput({ type: "Rehearsal" }), createdBy: null }))
      expect(await updateEvent(t.db, { eventId: id, ...eventInput({ type: "Gig", title: "" }) })).toEqual({
        success: false,
        error: "title-required"
      })
      expect((await eventRow(id)).type).toBe("Rehearsal")
      expect((await extensionsOf(id)).rehearsals).toHaveLength(1)
    })

    test("keeps Event details in their order across saves", async () => {
      const details = [
        { label: "Dress code", value: "Kavaj" },
        { label: "Bring", value: "Music folder and water" },
        { label: "Entrance", value: "Use the courtyard door" }
      ]
      const { id } = expectSuccess(await createEvent(t.db, { ...eventInput({ details }), createdBy: null }))
      const read = async () =>
        t.db
          .select({ label: eventDetail.label, value: eventDetail.value })
          .from(eventDetail)
          .where(eq(eventDetail.eventId, id))
          .orderBy(asc(eventDetail.sortOrder))
      expect(await read()).toEqual(details)

      const reordered = [details[2], details[0]] as typeof details
      expectSuccess(await updateEvent(t.db, { eventId: id, ...eventInput({ details: reordered }) }))
      expect(await read()).toEqual(reordered)
      expectSuccess(await updateEvent(t.db, { eventId: id, ...eventInput({ details: reordered }) }))
      expect(await read()).toEqual(reordered)

      expect(
        await updateEvent(t.db, { eventId: id, ...eventInput({ details: [{ label: "Bring", value: " " }] }) })
      ).toEqual({
        success: false,
        error: "detail-incomplete"
      })
    })

    test("replaces the Targets as a set, keeping a group archived since", async () => {
      const otherGigGroup = await t.group("gig-group")
      const gigGroup = await t.group("gig-group")
      const { id } = expectSuccess(
        await createEvent(t.db, {
          ...eventInput({ targets: [{ groupId: gigGroup }] }),
          createdBy: null
        })
      )
      await t.archiveGroup(gigGroup)

      expectSuccess(
        await updateEvent(t.db, {
          eventId: id,
          ...eventInput({
            targets: [{ groupId: gigGroup }, { groupId: otherGigGroup }]
          })
        })
      )
      const rows = await t.db
        .select({ groupId: eventTarget.groupId })
        .from(eventTarget)
        .where(eq(eventTarget.eventId, id))
      expect(rows).toHaveLength(2)

      expectSuccess(await updateEvent(t.db, { eventId: id, ...eventInput({ targets: [] }) }))
      expect(await t.db.select().from(eventTarget).where(eq(eventTarget.eventId, id))).toEqual([])
    })

    test("keeps an archived Location the Event already had, but offers it to no other", async () => {
      const locationId = await newLocation()
      const { id } = expectSuccess(await createEvent(t.db, { ...eventInput({ locationId }), createdBy: null }))
      expectSuccess(await archiveLocation(t.db, locationId))

      expectSuccess(await updateEvent(t.db, { eventId: id, ...eventInput({ locationId, title: "Renamed" }) }))
      expect((await eventRow(id)).locationId).toBe(locationId)

      const other = expectSuccess(await createEvent(t.db, { ...eventInput(), createdBy: null }))
      expect(await updateEvent(t.db, { eventId: other.id, ...eventInput({ locationId }) })).toEqual({
        success: false,
        error: "location-archived"
      })
      const [row] = await t.db.select({ active: location.active }).from(location).where(eq(location.id, locationId))
      expect(row?.active).toBe(false)
    })

    test("refuses a Participation mode that would strand Responses", async () => {
      const { id } = expectSuccess(
        await createEvent(t.db, { ...eventInput({ participationMode: "ResponseRequired" }), createdBy: null })
      )
      expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Published" }))
      await t.db.insert(eventResponse).values({ eventId: id, userId: await t.user(), answer: "Yes" })

      expect(await updateEvent(t.db, { eventId: id, ...eventInput({ participationMode: "None" }) })).toEqual({
        success: false,
        error: "participation-mode-locked"
      })
      // Between the two response modes nothing is stranded.
      expectSuccess(
        await updateEvent(t.db, { eventId: id, ...eventInput({ participationMode: "ResponseRequiredStrict" }) })
      )
    })

    test("refuses an Event that does not exist", async () => {
      expect(await updateEvent(t.db, { eventId: crypto.randomUUID(), ...eventInput() })).toEqual({
        success: false,
        error: "event-not-found"
      })
    })
  })
})

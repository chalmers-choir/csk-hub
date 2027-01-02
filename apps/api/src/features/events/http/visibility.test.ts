import { EVERY_STATUS, NOBODY_ELSE } from "@csk-hub/shared/shared/visibility"
import { associationMembership } from "@/core/db/schema/association-membership"
import { afterAll, expect, test } from "bun:test"
import { eq } from "drizzle-orm"
import { event } from "@/core/db/schema/events"
import { describeWithDatabase } from "@test/database"
import { createEventsTestDatabase } from "../test-support"
import { createEventsApi } from "./test-support"

const database = await createEventsTestDatabase()

describeWithDatabase("an Event for some that everyone in CSK may see", database, (t) => {
  afterAll(() => t.drop())
  const { h, json, joining, stored, form } = createEventsApi(t)

  type Caller = Awaited<ReturnType<typeof h.signedIn>>

  /** A Choir with a singer in it, someone in no Choir, and an organiser who isn't in the Choir either. */
  async function people() {
    const choir = await t.choir()
    const organiserGroupId = await t.group("gig-group")
    const organiser = await h.signedIn({ name: "Organiser" })
    await t.representative(organiser.member.id, organiserGroupId)
    const singer = await h.signedIn({ name: "Singer" })
    await joining(singer.member.id, choir)
    const visitor = await h.signedIn({ name: "Visitor" })
    await t.db.insert(associationMembership).values([
      { userId: organiser.member.id, status: "active", startDate: "2020-01-01" },
      { userId: visitor.member.id, status: "passive", startDate: "2020-01-01" }
    ])
    return { choir, organiserGroupId, organiser, singer, visitor, targets: [{ groupId: choir }] }
  }

  const everyone = { ...EVERY_STATUS, csk: true, choirs: [] }

  const pathOf = (eventId: string) => `/api/v1/events/${eventId}`
  const page = async (eventId: string, { cookie }: Caller) => json(await h.request(pathOf(eventId), { cookie }))
  const respond = (eventId: string, { cookie }: Caller, answer = "Yes") =>
    h.request(`${pathOf(eventId)}/response`, { cookie, body: { answer } })

  async function calendar(eventId: string, { cookie }: Caller) {
    const upcoming = await json(await h.request("/api/v1/events", { cookie }))
    const find = (items: unknown) => (items as Record<string, unknown>[]).find(({ id }) => id === eventId)
    return { entry: find(upcoming.items), pending: find(upcoming.pendingAttendance) !== undefined }
  }

  async function responses(eventId: string, { cookie }: Caller) {
    const view = await json(await h.request(`${pathOf(eventId)}/responses`, { cookie }))
    return {
      counts: view.counts,
      answered: (view.responses as { name: string }[]).map(({ name }) => name).sort(),
      notAnswered: (view.notAnswered as { name: string }[]).map(({ name }) => name)
    }
  }

  test("extra choir members see the Event without becoming expected respondents", async () => {
    const { organiserGroupId, organiser, singer, visitor, targets } = await people()
    const dk = await t.choir("DK")
    await joining(visitor.member.id, dk)
    const eventId = await stored({
      type: "Gig",
      participationMode: "ResponseRequired",
      organiserGroupId,
      targets,
      visibility: { csk: false, choirs: ["DK"], active: false, passive: true, former: false }
    })
    expect((await calendar(eventId, visitor)).entry).toMatchObject({ inAudience: false, response: null })
    expect((await calendar(eventId, singer)).entry).toMatchObject({ inAudience: true })
    expect(await responses(eventId, organiser)).toMatchObject({ notAnswered: ["Singer"] })
    expect((await respond(eventId, visitor)).status).toBe(200)
  })

  test("an Event that becomes one for a committee loses its extra readers, also when the change doesn't mention them", async () => {
    const { organiserGroupId, organiser, visitor, targets } = await people()
    await joining(visitor.member.id, await t.choir("MK"))
    const eventId = await stored({
      type: "Gig",
      organiserGroupId,
      targets,
      visibility: { csk: true, choirs: [], active: true, passive: true, former: false }
    })
    const status = async () => (await h.request(pathOf(eventId), { cookie: visitor.cookie })).status
    expect(await status()).toBe(200)

    const body = form({ type: "Gig", organiserGroupId, targets: [{ groupId: await t.group("other") }] })
    expect((await h.request(pathOf(eventId), { method: "PUT", cookie: organiser.cookie, body })).status).toBe(204)
    expect(await status()).toBe(404)
  })

  test("is listed for everyone, but asks and waits only for those it is for", async () => {
    const { organiserGroupId, organiser, singer, visitor, targets } = await people()
    const gig = { type: "Gig", participationMode: "ResponseRequired" } as const
    const eventId = await stored({ ...gig, organiserGroupId, targets, visibility: everyone })

    expect((await calendar(eventId, singer)).entry).toMatchObject({ inAudience: true, response: { answer: null } })
    expect((await calendar(eventId, visitor)).entry).toMatchObject({ inAudience: false, response: null })
    expect((await calendar(eventId, organiser)).entry).toMatchObject({ inAudience: false, response: null })
    expect(await responses(eventId, organiser)).toMatchObject({ answered: [], notAnswered: ["Singer"] })
    expect(await page(eventId, visitor)).toMatchObject({
      audienceAll: false,
      targets: [{}],
      permissions: { manage: false, viewResponses: false, respond: true }
    })

    expect((await respond(eventId, visitor)).status).toBe(200)
    expect((await calendar(eventId, visitor)).entry).toMatchObject({ inAudience: false, response: { answer: "Yes" } })
    expect(await responses(eventId, organiser)).toEqual({
      counts: { Yes: 1, No: 0, Maybe: 0 },
      answered: ["Visitor"],
      notAnswered: ["Singer"]
    })
  })

  test("switching it to those it is for hides it from the rest at once and keeps their answers for its managers", async () => {
    const { organiserGroupId, organiser, singer, visitor, targets } = await people()
    const values = {
      type: "Gig",
      participationMode: "ResponseRequired",
      organiserGroupId,
      targets: [{ groupId: targets[0]?.groupId }]
    }
    const eventId = await stored({
      type: "Gig",
      participationMode: "ResponseRequired",
      organiserGroupId,
      targets
    })
    const save = async (changes: object) => {
      const body = form({ ...values, ...changes })
      expect((await h.request(pathOf(eventId), { method: "PUT", cookie: organiser.cookie, body })).status).toBe(204)
      return (await json(await h.request(`${pathOf(eventId)}/editor`, { cookie: organiser.cookie }))).values
    }
    expect((await h.request(pathOf(eventId), { cookie: visitor.cookie })).status).toBe(404)

    expect(await save({ visibility: everyone })).toMatchObject({
      audienceAll: false,
      visibility: everyone,
      targets: [{ groupId: targets[0]?.groupId }]
    })
    expect((await respond(eventId, visitor)).status).toBe(200)

    expect(await save({ visibility: NOBODY_ELSE })).toMatchObject({ visibility: NOBODY_ELSE })
    expect((await h.request(pathOf(eventId), { cookie: visitor.cookie })).status).toBe(404)
    expect((await calendar(eventId, visitor)).entry).toBeUndefined()
    expect(await json(await respond(eventId, visitor, "No"))).toEqual({ code: "NOT_IN_AUDIENCE" })
    expect((await h.request(pathOf(eventId), { cookie: singer.cookie })).status).toBe(200)
    expect(await responses(eventId, organiser)).toMatchObject({ answered: ["Visitor"], notAnswered: ["Singer"] })
  })

  test("a Rehearsal's attending names stay with those it is for and its managers", async () => {
    const { organiserGroupId, organiser, singer, visitor, targets } = await people()
    const open = { organiserGroupId, targets, visibility: everyone, participationMode: "ResponseRequired" } as const
    const rehearsal = await stored({ ...open, type: "Rehearsal" })
    const concert = await stored({ ...open, type: "Concert" })
    for (const eventId of [rehearsal, concert]) expect((await respond(eventId, singer)).status).toBe(200)

    const attending = async (eventId: string, caller: Caller) => {
      const { summary } = (await page(eventId, caller)).responses as { summary: { attending: unknown[] } | null }
      return summary?.attending.length ?? null
    }
    expect(await attending(rehearsal, singer)).toBe(1)
    expect(await attending(rehearsal, organiser)).toBe(1)
    expect(await attending(rehearsal, visitor)).toBeNull()
    expect(await attending(concert, visitor)).toBe(1)
  })

  test("places go in sign-up order whoever it is for, and nobody hidden from it keeps waiting", async () => {
    const { organiserGroupId, organiser, singer, visitor, targets } = await people()
    const second = await h.signedIn({ name: "Second visitor" })
    await t.db
      .insert(associationMembership)
      .values({ userId: second.member.id, status: "active", startDate: "2020-01-01" })
    const eventId = await stored({
      type: "Social",
      participationMode: "Registration",
      organiserGroupId,
      targets,
      visibility: everyone,
      registration: { capacity: 1, questions: [] }
    })
    const registration = `${pathOf(eventId)}/registration`
    const register = ({ cookie }: Caller) => h.request(registration, { method: "PUT", cookie, body: { answers: [] } })
    const own = async (caller: Caller) =>
      ((await page(eventId, caller)).registration as { own: Record<string, unknown> }).own

    for (const caller of [visitor, second, singer]) expect((await register(caller)).status).toBe(200)
    expect(await own(visitor)).toMatchObject({ status: "Registered" })
    expect(await own(second)).toMatchObject({ status: "Waitlisted", queuePosition: 1 })
    expect(await own(singer)).toMatchObject({ status: "Waitlisted", queuePosition: 2 })

    await t.db.update(event).set({ visibility: NOBODY_ELSE }).where(eq(event.id, eventId))
    expect(await own(singer)).toMatchObject({ queuePosition: 1 })
    const roster = await json(await h.request(`${pathOf(eventId)}/registrations`, { cookie: organiser.cookie }))
    expect(roster.confirmed).toMatchObject([{ name: "Visitor" }])
  })

  test("attendance waits for those it is for, and others appear once they said or reported they came", async () => {
    const { organiserGroupId, organiser, singer, visitor, targets } = await people()
    const reporting = await h.signedIn({ name: "Reporting" })
    await t.db
      .insert(associationMembership)
      .values({ userId: reporting.member.id, status: "active", startDate: "2020-01-01" })
    await h.signedIn({ name: "Absent visitor" })
    const eventId = await stored({
      type: "Gig",
      participationMode: "ResponseRequiredStrict",
      organiserGroupId,
      targets,
      visibility: everyone
    })
    expect((await respond(eventId, visitor)).status).toBe(200)
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3600_000)
    await t.db
      .update(event)
      .set({ startsAt: hoursAgo(3), endsAt: hoursAgo(1) })
      .where(eq(event.id, eventId))

    expect((await calendar(eventId, singer)).pending).toBe(true)
    expect((await calendar(eventId, visitor)).pending).toBe(false)
    const attendance = `${pathOf(eventId)}/attendance`
    const reported = await h.request(attendance, {
      cookie: reporting.cookie,
      body: { kind: "self", status: "Present" }
    })
    expect(reported.status).toBe(200)

    const { members } = await json(await h.request(attendance, { cookie: organiser.cookie }))
    expect((members as { name: string; status: string | null }[]).map(({ name, status }) => [name, status])).toEqual([
      ["Reporting", "Present"],
      ["Singer", null],
      ["Visitor", null]
    ])
  })
})

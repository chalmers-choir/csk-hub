import { afterAll, expect, test } from "bun:test"
import { describeWithDatabase } from "@test/database"
import { addDays, stockholmToday } from "@csk-hub/shared/core/dates"
import { currentOrganisationYear, organisationYearPeriod, PositionCode } from "@csk-hub/shared/core/org-structure"
import { eq, isNotNull, sql } from "drizzle-orm"
import { AuthorizationDeniedError, createAuthorization } from "@/core/authz/authorization"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event } from "@/core/db/schema/events"
import { directMembership, positionAppointment } from "@/core/db/schema/org-structure"
import { endAppointment, removeDirectMembership } from "@/features/org-structure"
import { type EventsAccess, readEvents, withEventPermission } from "../access"
import { createRehearsalSeries } from "../rehearsal-series"
import { createEvent } from "../events"
import { changeEventStatus } from "../lifecycle"
import { respondToEvent } from "../responses"
import { createEventsTestDatabase, eventInput, expectSuccess } from "../test-support"
import { getEventEditor, getEventFormOptions } from "./editor/query"
import { listManagedEvents as managedPage } from "./list/query"
import { listLocations } from "./locations/query"
import { getEventResponses } from "./responses/query"

const database = await createEventsTestDatabase()
let viewer: string | null = null

describeWithDatabase("Event delegation at protected reads and writes", database, (t) => {
  afterAll(t.drop)
  const access: EventsAccess = {
    database: t.db,
    authorize: createAuthorization({
      database: t.db,
      readSession: async () => (viewer ? { user: { id: viewer } } : null)
    }).forCurrentRequest
  }

  const listManagedEvents = async (from: EventsAccess, filters: Parameters<typeof managedPage>[2]) =>
    (await readEvents(from, (tx, scope) => managedPage(tx, scope, filters))).items

  async function leave(database: Database, userId: string) {
    const [membership] = await t.db.select().from(directMembership).where(eq(directMembership.userId, userId))
    return removeDirectMembership(database, { membershipId: membership?.id as string, date: "2026-11-16" })
  }

  test("anonymous reads fail without route guards", async () => {
    viewer = null
    await expect(listManagedEvents(access, { now: new Date(), when: "upcoming" })).rejects.toBeInstanceOf(
      AuthorizationDeniedError
    )
    await expect(getEventFormOptions(access)).rejects.toBeInstanceOf(AuthorizationDeniedError)
    expect(await getEventEditor(access, crypto.randomUUID())).toBeNull()
  })

  test("the Admin Responses view uses the snapshot established by authorization", async () => {
    const admin = await t.user("Response Admin")
    const singer = await t.user("Respondent")
    const now = new Date("2026-11-01T12:00:00Z")
    await t.db.update(user).set({ role: "admin" }).where(eq(user.id, admin))
    const { id } = expectSuccess(
      await createEvent(t.db, { ...eventInput({ participationMode: "ResponseRequired" }), createdBy: admin })
    )
    expectSuccess(await changeEventStatus(t.db, { eventId: id, status: "Published" }))
    const authorize = createAuthorization({
      database: t.db,
      readSession: async () => ({ user: { id: admin } })
    }).forCurrentRequest

    const beforeResponse = await getEventResponses(
      {
        database: t.db,
        async authorize(connection) {
          const authorization = await authorize(connection)
          expectSuccess(await respondToEvent(t.db, { userId: singer, eventId: id, response: { answer: "Yes" }, now }))
          return authorization
        }
      },
      { eventId: id, now }
    )
    expect(beforeResponse).toMatchObject({
      counts: { Yes: 0 },
      notAnswered: expect.arrayContaining([{ id: singer, name: "Respondent", associationStatus: null }])
    })
    expect(await getEventResponses({ database: t.db, authorize }, { eventId: id, now })).toMatchObject({
      counts: { Yes: 1 },
      responses: [expect.objectContaining({ userId: singer, answer: "Yes" })]
    })
  })

  test("exact organiser delegation covers reads; targets and creator confer no authority", async () => {
    const holder = await t.user()
    const stranger = await t.user()
    const organiser = await t.board()
    const otherGroup = await t.group("gig-group")
    const choir = await t.choir()
    await t.representative(holder, organiser)
    await t.representative(holder, choir)
    const owned = expectSuccess(
      await createEvent(t.db, { ...eventInput({ organiserGroupId: organiser }), createdBy: stranger })
    )
    const foreign = expectSuccess(
      await createEvent(t.db, {
        ...eventInput({ organiserGroupId: otherGroup, targets: [{ groupId: organiser }] }),
        createdBy: holder
      })
    )
    const choirEvent = expectSuccess(
      await createEvent(t.db, { ...eventInput({ organiserGroupId: choir }), createdBy: holder })
    )
    const unowned = expectSuccess(await createEvent(t.db, { ...eventInput(), createdBy: null }))
    viewer = holder
    const rows = await listManagedEvents(access, { now: new Date("2020-01-01"), when: "upcoming" })
    expect(rows.map(({ id }) => id)).toEqual([owned.id])
    expect(await getEventEditor(access, owned.id)).toMatchObject({ id: owned.id })
    for (const id of [foreign.id, choirEvent.id, unowned.id]) {
      expect(await getEventEditor(access, id)).toBeNull()
    }
    const options = await getEventFormOptions(access)
    expect(options.organiserGroupIds).toEqual([organiser])
    expect(options.users.length).toBeGreaterThan(0)
    expect(options.users.every((entry) => entry.email === null)).toBe(true)
    await expect(listLocations(access)).rejects.toBeInstanceOf(AuthorizationDeniedError)
    viewer = stranger
    expect(await listManagedEvents(access, { now: new Date("2020-01-01"), when: "upcoming" })).toEqual([])
  })

  test("a committee's Helpers and whoever leads it from the Board manage its Events, last year's included", async () => {
    const thisYear = currentOrganisationYear(stockholmToday())
    const lastYears = await t.group("social-committee", null, thisYear - 1)
    const committee = await t.group("social-committee")
    const board = await t.board()
    const helper = await t.user()
    const leader = await t.user()
    const formerHelper = await t.user()
    await t.member(helper, committee, organisationYearPeriod(thisYear))
    await t.member(formerHelper, lastYears, organisationYearPeriod(thisYear - 1))
    await t.appointForYear(leader, board, PositionCode.SocialCoordinator)

    // Written straight to the table, as nobody can plan a new Event in last year's name.
    const { id } = expectSuccess(
      await createEvent(t.db, {
        ...eventInput({ type: "Social", organiserGroupId: committee }),
        createdBy: formerHelper
      })
    )
    await t.db.update(event).set({ organiserGroupId: lastYears }).where(eq(event.id, id))

    for (const manager of [helper, leader]) {
      viewer = manager
      const rows = await listManagedEvents(access, { now: new Date("2020-01-01"), when: "upcoming" })
      expect(rows.map((row) => row.id)).toContain(id)
      const editor = await getEventEditor(access, id)
      expect(editor?.options.officialOrganiserGroupIds.Social).toEqual(expect.arrayContaining([committee, lastYears]))
      expect((await getEventFormOptions(access)).officialOrganiserGroupIds.Social).not.toContain(lastYears)
    }
    viewer = formerHelper
    expect(await listManagedEvents(access, { now: new Date("2020-01-01"), when: "upcoming" })).toEqual([])
    expect(await getEventEditor(access, id)).toBeNull()
  })

  test("a Konsertmästare finds, edits and may organise a Choir's Concerts, and nothing else of the Choir's", async () => {
    const kk = await t.choir()
    const mk = await t.choir()
    const konsertmastare = await t.user()
    const first = await t.user()
    await t.member(konsertmastare, kk)
    await t.appointForYear(konsertmastare, kk, PositionCode.ChoirConcertMaster)
    await t.appointForYear(first, await t.board(), PositionCode.FirstConcertMaster)

    const add = async (type: "Concert" | "Rehearsal", organiserGroupId: string) =>
      expectSuccess(await createEvent(t.db, { ...eventInput({ type, organiserGroupId }), createdBy: null })).id
    const kkConcert = await add("Concert", kk)
    const mkConcert = await add("Concert", mk)
    const kkRehearsal = await add("Rehearsal", kk)

    async function managed(userId: string) {
      viewer = userId
      const rows = await listManagedEvents(access, { now: new Date("2020-01-01"), when: "upcoming" })
      const editable = []
      for (const id of [kkConcert, mkConcert, kkRehearsal]) if (await getEventEditor(access, id)) editable.push(id)
      const listed = [kkConcert, mkConcert, kkRehearsal].filter((id) => rows.some((row) => row.id === id))
      expect(listed).toEqual(editable)
      return editable
    }
    expect(await managed(konsertmastare)).toEqual([kkConcert])
    expect((await getEventFormOptions(access)).officialOrganiserGroupIds.Concert).toEqual([kk])
    expect(await managed(first)).toEqual([kkConcert, mkConcert])
    expect((await getEventFormOptions(access)).officialOrganiserGroupIds.Concert).toEqual(
      expect.arrayContaining([kk, mk])
    )

    // On the Board they also edit the Choir's rehearsals, which must keep the Choir as organiser.
    const series = {
      name: "KK rehearsals",
      choirGroupId: kk,
      title: "Rehearsal",
      dates: [addDays(stockholmToday(), 7)],
      startTime: "18:30",
      endTime: "21:00",
      createdBy: null
    }
    expectSuccess(await createRehearsalSeries(t.db, series, stockholmToday()))
    const [rehearsal] = await t.db.select({ id: event.id }).from(event).where(isNotNull(event.seriesId))
    const { options } = (await getEventEditor(access, rehearsal?.id as string)) ?? {}
    expect(options?.officialOrganiserGroupIds.Rehearsal).toContain(kk)
    expect(options?.organiserGroupIds).not.toContain(kk)

    viewer = konsertmastare
    const create = (type: "Concert" | "Rehearsal", organiserGroupId: string) =>
      withEventPermission(
        access,
        { action: "event.create", eventId: null, proposed: { organiserGroupId, type } },
        async () => "allowed"
      )
    expect(await create("Concert", kk)).toBe("allowed")
    await expect(create("Concert", mk)).rejects.toBeInstanceOf(AuthorizationDeniedError)
    await expect(create("Rehearsal", kk)).rejects.toBeInstanceOf(AuthorizationDeniedError)
  })

  test("an edit keeps others from changing the Event, and holds up no change to the organisation", async () => {
    const holder = await t.user()
    const organiser = await t.group("gig-group")
    const positionId = await t.representative(holder, organiser)
    const stored = expectSuccess(
      await createEvent(t.db, { ...eventInput({ organiserGroupId: organiser }), createdBy: holder })
    )
    viewer = holder
    await withEventPermission(access, { action: "event.update", eventId: stored.id }, async () => {
      const withoutWaiting = (operation: (tx: Transaction) => Promise<unknown>) =>
        t.db.transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL lock_timeout = '100ms'`)
          return operation(tx)
        })
      await expect(
        withoutWaiting((tx) => tx.update(event).set({ organiserGroupId: null }).where(eq(event.id, stored.id)))
      ).rejects.toMatchObject({ cause: { code: "55P03" } })
      expect(
        await withoutWaiting((tx) => endAppointment(tx, { appointmentId: positionId, endDate: "2026-11-16" }))
      ).toMatchObject({ success: true })
    })
    expect(await getEventEditor(access, stored.id)).toBeNull()
  })

  test("departure, handover, archival and User deactivation remove delegated authority", async () => {
    const holder = await t.user()
    const organiser = await t.group("gig-group")
    await t.representative(holder, organiser)
    const stored = expectSuccess(
      await createEvent(t.db, { ...eventInput({ organiserGroupId: organiser }), createdBy: holder })
    )
    viewer = holder
    expect(await getEventEditor(access, stored.id)).toMatchObject({ id: stored.id })
    await t.db.update(positionAppointment).set({ endDate: "2026-11-16" }).where(eq(positionAppointment.userId, holder))
    expect(await getEventEditor(access, stored.id)).toBeNull()
    await t.db.update(positionAppointment).set({ endDate: null }).where(eq(positionAppointment.userId, holder))
    expect(await leave(t.db, holder)).toMatchObject({
      success: false,
      error: "membership-dependency"
    })
    expect(await getEventEditor(access, stored.id)).toMatchObject({ id: stored.id })
    await t.db.update(positionAppointment).set({ endDate: "2026-11-16" }).where(eq(positionAppointment.userId, holder))
    expect(await leave(t.db, holder)).toMatchObject({
      success: true
    })
    expect(await getEventEditor(access, stored.id)).toBeNull()
    await t.db.update(directMembership).set({ endDate: null }).where(eq(directMembership.userId, holder))
    await t.db.update(positionAppointment).set({ endDate: null }).where(eq(positionAppointment.userId, holder))
    await t.archiveGroup(organiser)
    expect(await getEventEditor(access, stored.id)).toBeNull()
    const admin = await t.user()
    await t.db.update(user).set({ role: "admin" }).where(eq(user.id, admin))
    viewer = admin
    expect(await getEventEditor(access, stored.id)).toMatchObject({ id: stored.id })
    expect(await getEventFormOptions(access)).toMatchObject({
      users: expect.arrayContaining([expect.objectContaining({ email: expect.any(String) })])
    })
    await t.db.update(user).set({ banned: true }).where(eq(user.id, admin))
    await expect(getEventFormOptions(access)).rejects.toBeInstanceOf(AuthorizationDeniedError)
  })
})

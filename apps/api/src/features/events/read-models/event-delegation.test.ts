import { afterAll, expect, test } from "bun:test"
import { describeWithDatabase } from "@test/database"
import { eq, sql } from "drizzle-orm"
import { AuthorizationDeniedError, createAuthorization } from "@/core/authz/authorization"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event } from "@/core/db/schema/events"
import { directMembership, positionAppointment } from "@/core/db/schema/org-structure"
import { archiveGroup, endAppointment, removeDirectMembership } from "@/features/org-structure"
import { type EventsAccess, withEventPermission } from "../access"
import { createEvent } from "../events"
import { changeEventStatus } from "../lifecycle"
import { respondToEvent } from "../responses"
import { createEventsTestDatabase, eventInput, expectSuccess } from "../test-support"
import { getEventEditor, getEventFormOptions } from "./editor/query"
import { listManagedEvents } from "./list/query"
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
      notAnswered: expect.arrayContaining([{ id: singer, name: "Respondent" }])
    })
    expect(await getEventResponses({ database: t.db, authorize }, { eventId: id, now })).toMatchObject({
      counts: { Yes: 1 },
      responses: [expect.objectContaining({ userId: singer, answer: "Yes" })]
    })
  })

  test("exact organiser delegation covers reads; targets and creator confer no authority", async () => {
    const holder = await t.user()
    const stranger = await t.user()
    const organiser = await t.group("board")
    const otherGroup = await t.group("gig-group")
    const choir = await t.choir()
    await t.representative(holder, organiser)
    await t.representative(holder, choir)
    const owned = expectSuccess(
      await createEvent(t.db, { ...eventInput({ organiserGroupId: organiser }), createdBy: stranger })
    )
    const foreign = expectSuccess(
      await createEvent(t.db, {
        ...eventInput({ organiserGroupId: otherGroup, targets: [{ groupId: organiser, voiceFamily: null }] }),
        createdBy: holder
      })
    )
    const choirEvent = expectSuccess(
      await createEvent(t.db, { ...eventInput({ organiserGroupId: choir }), createdBy: holder })
    )
    const unowned = expectSuccess(await createEvent(t.db, { ...eventInput(), createdBy: holder }))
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

  test("Event authorization locks serialize with departure, Position termination, archival and organiser reassignment", async () => {
    const holder = await t.user()
    const organiser = await t.group("gig-group")
    const positionId = await t.representative(holder, organiser)
    const stored = expectSuccess(
      await createEvent(t.db, { ...eventInput({ organiserGroupId: organiser }), createdBy: holder })
    )
    viewer = holder
    await withEventPermission(access, { action: "event.update", eventId: stored.id }, async () => {
      for (const operation of [
        (tx: Transaction) => endAppointment(tx, { appointmentId: positionId, endDate: "2026-11-16" }),
        (tx: Transaction) => leave(tx, holder),
        (tx: Transaction) => archiveGroup(tx, organiser),
        (tx: Transaction) => tx.update(event).set({ organiserGroupId: null }).where(eq(event.id, stored.id))
      ]) {
        await expect(
          t.db.transaction(async (tx) => {
            await tx.execute(sql`SET LOCAL lock_timeout = '100ms'`)
            return operation(tx)
          })
        ).rejects.toMatchObject({ cause: { code: "55P03" } })
      }
    })
    expect(await endAppointment(t.db, { appointmentId: positionId, endDate: "2026-11-16" })).toMatchObject({
      success: true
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

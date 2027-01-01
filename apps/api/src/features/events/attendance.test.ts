import { afterAll, expect, test } from "bun:test"
import { insertMemberships } from "@test/memberships"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { authorizationForValidatedUser } from "@/core/authz/authorization"
import { user } from "@/core/db/schema/auth"
import { event, eventAttendance, eventResponse, eventTarget } from "@/core/db/schema/events"
import { positionAppointment } from "@/core/db/schema/org-structure"
import { describeWithDatabase } from "@test/database"
import { eq } from "drizzle-orm"
import { getAttendanceRoster, ownAttendance, recordAttendance } from "./attendance"
import { createEventsTestDatabase, uniqueName } from "./test-support"

const database = await createEventsTestDatabase()
const starts = new Date("2026-12-14T17:00:00Z")
const ends = new Date("2026-12-14T19:00:00Z")
const after = new Date("2026-12-15T12:00:00Z")

describeWithDatabase("Attendance", database, (t) => {
  afterAll(() => t.drop())

  const access = (id: string) => ({
    database: t.db,
    authorize: authorizationForValidatedUser(t.db, id).forCurrentRequest
  })

  test("no RSVP inference; self report, correction, scoped roll call and staff precedence", async () => {
    const choir = await t.choir()
    const otherChoir = await t.choir()
    const section = await t.group(GroupType.Section, choir)
    const otherSection = await t.group(GroupType.Section, otherChoir)
    const singer = await t.user("Singer")
    const parent = await t.user("Parent")
    const otherParent = await t.user("Other parent")
    const outsider = await t.user("Outsider")
    const admin = await t.user("Admin")
    await t.db.update(user).set({ role: "admin" }).where(eq(user.id, admin))
    for (const [userId, sectionId, choirId] of [
      [singer, section, choir],
      [parent, section, choir],
      [otherParent, otherSection, otherChoir]
    ] as const) {
      await insertMemberships(
        t.db,
        { userId, groupId: choirId, startDate: "2020-01-01" },
        { userId, groupId: sectionId, startDate: "2020-01-01", voice: "B1" }
      )
    }
    for (const [userId, contextGroupId] of [
      [parent, section],
      [otherParent, otherSection]
    ] as const) {
      await t.db
        .insert(positionAppointment)
        .values({ userId, contextGroupId, positionCode: PositionCode.SectionParent, startDate: "2020-01-01" })
    }
    const [row] = await t.db
      .insert(event)
      .values({
        title: uniqueName("Rehearsal"),
        type: "Rehearsal",
        status: "Published",
        startsAt: starts,
        endsAt: ends,
        participationMode: "ResponseRequiredStrict",
        audienceAll: false
      })
      .returning({ id: event.id })
    if (!row) throw new Error("No test event created")
    const eventId = row.id
    await t.db.insert(eventTarget).values({ eventId, groupId: choir })
    await t.db.insert(eventResponse).values({ eventId, userId: singer, answer: "Yes" })
    expect(await ownAttendance(t.db, eventId, singer)).toBeNull()
    expect(await getAttendanceRoster(access(singer), eventId, after)).toBeNull()
    expect(await getAttendanceRoster(access(otherParent), eventId, after)).toBeNull()
    expect(await getAttendanceRoster(access(parent), eventId, starts)).toMatchObject({
      members: [
        { userId: parent, status: null },
        { userId: singer, status: null }
      ]
    })
    const self = (status: "Present" | "Absent", now = after) =>
      recordAttendance(access(singer), { eventId, input: { kind: "self", status }, now })
    const staff = (id: string, subjectId = singer) =>
      recordAttendance(access(id), {
        eventId,
        input: { kind: "management", subjectId, status: "Excused" },
        now: starts
      })
    expect((await self("Present", starts)).success).toBe(false)
    expect(
      (await recordAttendance(access(outsider), { eventId, input: { kind: "self", status: "Present" }, now: after }))
        .success
    ).toBe(false)
    expect((await self("Present")).success).toBe(true)
    expect((await self("Absent")).success).toBe(true)
    expect(await ownAttendance(t.db, eventId, singer)).toMatchObject({ status: "Absent", recordedBy: singer })
    expect(await getAttendanceRoster(access(parent), eventId, after)).toMatchObject({
      members: [
        { userId: parent, status: null },
        { userId: singer, status: "Absent", selfReported: true }
      ]
    })
    expect((await staff(otherParent)).success).toBe(false)
    expect((await staff(outsider)).success).toBe(false)
    expect((await staff(parent)).success).toBe(true)
    expect((await self("Present")).success).toBe(false)
    expect(await ownAttendance(t.db, eventId, singer)).toMatchObject({ status: "Excused", recordedBy: parent })
    expect((await staff(admin)).success).toBe(true)
    expect((await staff(admin, outsider)).success).toBe(false)
    expect(await t.db.select().from(eventAttendance).where(eq(eventAttendance.eventId, eventId))).toHaveLength(1)
    expect(await t.db.select().from(eventResponse).where(eq(eventResponse.eventId, eventId))).toMatchObject([
      { answer: "Yes" }
    ])
  })
})

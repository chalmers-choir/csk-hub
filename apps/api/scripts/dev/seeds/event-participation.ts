import { stockholmDate } from "@csk-hub/shared/core/dates"
import { PositionCode } from "@csk-hub/shared/core/org-structure"
import { collectsResponses, type ParticipationMode, type RsvpAnswer } from "@csk-hub/shared/features/events/model"
import { and, eq, inArray } from "drizzle-orm"
import type { Database } from "@/core/db"
import { activeOn } from "@/core/db/periods"
import { absenceReason, event, eventAttendance, eventResponse } from "@/core/db/schema/events"
import { positionAppointment } from "@/core/db/schema/org-structure"
import { listMembershipsOnDate } from "@/features/org-structure"
import { listActiveAudience } from "@/features/events/responses"
import { DEMO_ACCOUNTS } from "./accounts"
import { pick, share } from "./data"
import { seedRegistrations } from "./event-registrations"

/** Answers and Attendance, with the Registrations. Everything comes from people in the Event's Audience. */

const DAY = 24 * 60 * 60 * 1000
const ABSENCE_REASONS = ["Sjuk", "Tenta", "Jobb", "Bortrest"]
const OWN_REASONS = ["Flyttar den dagen", "Min syster gifter sig", "Hinner inte tillbaka från praktiken"]
const COMMENTS = ["Kommer en kvart sent", "Måste gå lite tidigare", "Kan hjälpa till att ställa i ordning"]

/** Upcoming Events are left for the demo accounts to answer themselves, except some with limited places. */
export async function seedParticipation(database: Database, eventIds: string[], now: Date) {
  const reasons: string[] = []
  for (const label of ABSENCE_REASONS) reasons.push(await findOrCreateAbsenceReason(database, label))
  if (eventIds.length === 0) return
  const events = await database
    .select()
    .from(event)
    .where(and(inArray(event.id, eventIds), eq(event.status, "Published")))
  const accounts = new Set<string>(DEMO_ACCOUNTS.map(({ id }) => id))
  for (const row of events) {
    const past = row.startsAt < now
    const audience = await listActiveAudience(database, row, now)
    const people = audience.filter(({ id }) => past || !accounts.has(id)).map(({ id }) => id)
    const answeredBefore = past ? row.startsAt : now
    if (row.participationMode === "Registration") await seedRegistrations(database, row, { people, audience, now })
    if (!collectsResponses(row.participationMode)) continue

    const responses = people.flatMap((userId) => {
      const key = `${row.title}:${row.startsAt.toISOString()}:${userId}`
      const response = responseFor(key, row.participationMode, reasons)
      if (!response) return []
      const respondedAt = new Date(answeredBefore.getTime() - (0.1 + share(`${key}:time`) * 6) * DAY)
      return [{ eventId: row.id, userId, respondedAt, ...response }]
    })
    if (responses.length > 0) await database.insert(eventResponse).values(responses)
    if (past && (row.type === "Rehearsal" || row.type === "Concert"))
      await recordAttendance(database, row, people, responses)
  }
}

type Response = { answer: RsvpAnswer; comment?: string; absenceReasonId?: string; reasonText?: string }

function responseFor(key: string, mode: ParticipationMode, reasons: string[]): Response | null {
  const chance = share(key)
  if (chance < 0.25) return null
  if (chance < 0.8) return { answer: "Yes", comment: chance < 0.3 ? pick(COMMENTS, key) : undefined }
  if (chance < 0.9 && mode === "ResponseRequired") return { answer: "Maybe" }
  return chance < 0.95
    ? { answer: "No", absenceReasonId: pick(reasons, key) }
    : { answer: "No", reasonText: pick(OWN_REASONS, key) }
}

/** A few are left out, as if whoever took attendance missed them. */
async function recordAttendance(
  database: Database,
  { id: eventId, startsAt, endsAt }: typeof event.$inferSelect,
  people: string[],
  responses: { userId: string; answer: RsvpAnswer }[]
) {
  const saidNo = new Set(responses.filter(({ answer }) => answer === "No").map(({ userId }) => userId))
  const date = stockholmDate(startsAt)
  const memberships = await listMembershipsOnDate(database, { date, groupIds: null })
  const parents = await database
    .select({ sectionId: positionAppointment.contextGroupId, userId: positionAppointment.userId })
    .from(positionAppointment)
    .where(and(eq(positionAppointment.positionCode, PositionCode.SectionParent), activeOn(positionAppointment, date)))
  const parentOf = new Map(parents.map(({ sectionId, userId }) => [sectionId, userId]))
  const recorderOf = new Map(
    memberships
      .filter(({ groupType }) => groupType === "section")
      .map(({ userId, groupId }) => [userId, parentOf.get(groupId)])
  )
  const attendance = people.flatMap((userId) => {
    const chance = share(`${eventId}:${userId}:attendance`)
    if (chance < 0.05) return []
    const status = saidNo.has(userId) ? ("Excused" as const) : chance < 0.9 ? ("Present" as const) : ("Absent" as const)
    return [{ eventId, userId, status, recordedBy: recorderOf.get(userId) ?? null, recordedAt: endsAt }]
  })
  if (attendance.length > 0) await database.insert(eventAttendance).values(attendance)
}

async function findOrCreateAbsenceReason(database: Database, label: string) {
  const [found] = await database
    .select({ id: absenceReason.id })
    .from(absenceReason)
    .where(and(eq(absenceReason.label, label), eq(absenceReason.active, true)))
  if (found) return found.id
  const [created] = await database.insert(absenceReason).values({ label }).returning({ id: absenceReason.id })
  if (!created) throw new Error(`No Absence reason created for ${label}.`)
  return created.id
}

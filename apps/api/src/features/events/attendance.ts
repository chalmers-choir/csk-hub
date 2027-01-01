import { stockholmDate } from "@csk-hub/shared/core/dates"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { and, eq, sql } from "drizzle-orm"
import type { AuthorizationActor } from "@/core/authz"
import { acceptsAttendance, hasAttendance } from "@/core/authz/attendance-policies"
import { type AudienceMember, inAudience } from "@/core/authz/event-audience"
import type { AttendanceEventAttributes } from "@/core/authz/model"
import { evaluatePermission } from "@/core/authz/policy-registry"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event, eventAttendance, eventRegistration, eventResponse, eventTarget } from "@/core/db/schema/events"
import {
  audienceMembersOn,
  getAudienceMember,
  getGroupAuthorizationFacts,
  lockGroupAuthorizationFacts,
  lockRepresentationFacts
} from "@/features/org-structure"
import { eventGroupContext, targetFacts, type EventsAccess } from "./access"
import { RuleViolation, runEventCommand } from "./operation"

export type AttendanceStatus = typeof eventAttendance.$inferSelect.status

/** A self-report cannot replace a record saved by another person, even on a stale client. */
export async function ownAttendance(database: Database, eventId: string, userId: string) {
  const [row] = await database
    .select({
      status: eventAttendance.status,
      recordedBy: eventAttendance.recordedBy,
      recordedAt: eventAttendance.recordedAt
    })
    .from(eventAttendance)
    .where(and(eq(eventAttendance.eventId, eventId), eq(eventAttendance.userId, userId)))
  return row ?? null
}

type AttendanceInput =
  | { kind: "self"; status: Exclude<AttendanceStatus, "Excused"> }
  | { kind: "management"; subjectId: string; status: AttendanceStatus }

/**
 * The same row is used by self-reports and roll call. Lock actor/subject relationships
 * before event facts, then recheck current authority and the event's audience at its start.
 * The conditional upsert additionally preserves any staff record under a concurrent write.
 */
export function recordAttendance(
  { database, authorize }: EventsAccess,
  { eventId, input, now = new Date() }: { eventId: string; input: AttendanceInput; now?: Date }
) {
  return runEventCommand(database, async (tx) => {
    const initialAccess = await authorize(tx)
    const initialActor = initialAccess.requirePermission({ action: "app.access" })
    const subjectId = input.kind === "self" ? initialActor.userId : input.subjectId

    // Match org-structure's stable user-lock order for writes touching two people.
    for (const userId of [...new Set([initialActor.userId, subjectId])].sort()) {
      await lockGroupAuthorizationFacts(tx, { userId, groupIds: [] })
    }
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    const [observed] = await tx
      .select({ organiserGroupId: event.organiserGroupId })
      .from(event)
      .where(eq(event.id, eventId))
    if (!observed) throw new RuleViolation("attendance-not-allowed")

    const groupIds = observed.organiserGroupId ? [observed.organiserGroupId] : []
    const facts = await lockRepresentationFacts(tx, { userId: actor.userId, groupIds })
    const [row] = await tx.select().from(event).where(eq(event.id, eventId)).for("share")
    if (!row || row.organiserGroupId !== observed.organiserGroupId) throw new RuleViolation("attendance-not-allowed")
    const stored = await tx
      .select({
        groupId: eventTarget.groupId,
        voiceFamily: eventTarget.voiceFamily,
        voiceCapability: eventTarget.voiceCapability
      })
      .from(eventTarget)
      .where(eq(eventTarget.eventId, eventId))
    const targets = targetFacts(facts, stored)
    const [subject] = await tx.select({ id: user.id }).from(user).where(eq(user.id, subjectId))
    if (!subject) throw new RuleViolation("attendance-not-allowed")

    const member = await getAudienceMember(tx, { userId: subjectId, from: stockholmDate(row.startsAt) })
    const allowed =
      input.kind === "self"
        ? access.can({
            action: "attendance.reportOwn",
            context: { event: row, targets, member, ownRecord: await ownAttendance(tx, eventId, subjectId), now }
          })
        : access.can({
            action: "attendance.record",
            context: {
              ...eventGroupContext(facts, row.organiserGroupId),
              event: row,
              targets,
              member,
              now
            }
          })
    if (!allowed) throw new RuleViolation("attendance-not-allowed")

    const values = { status: input.status, recordedBy: actor.userId, recordedAt: now }
    const [saved] = await tx
      .insert(eventAttendance)
      .values({ eventId, userId: subjectId, ...values })
      .onConflictDoUpdate({
        target: [eventAttendance.eventId, eventAttendance.userId],
        set: values,
        setWhere: input.kind === "self" ? eq(eventAttendance.recordedBy, subjectId) : undefined
      })
      .returning({ id: eventAttendance.id })
    if (!saved) throw new RuleViolation("attendance-not-allowed")
  })
}

type AttendanceEvent = AttendanceEventAttributes & { targets: ReturnType<typeof targetFacts> }

/**
 * The members whose attendance the actor may see, or null when there are none and the actor doesn't manage the Event.
 * Everyone it is for, and of the others it is open to only those who said they would come or have a record.
 * Evaluated on the Event's date, not on today's choir placement.
 */
export async function attendanceRoster(
  database: Database,
  event: AttendanceEvent,
  actor: AuthorizationActor,
  facts: Awaited<ReturnType<typeof getGroupAuthorizationFacts>>,
  now: Date
) {
  if (!hasAttendance(event, now)) return null

  const context = { ...eventGroupContext(facts, event.organiserGroupId), event, targets: event.targets, now }
  const canManage = evaluatePermission(actor, { action: "event.manage", context })
  const isSectionParent = facts.positionAppointments.some(
    ({ positionCode }) => positionCode === PositionCode.SectionParent
  )
  if (!canManage && !isSectionParent) return null

  const memberOf = await audienceMembersOn(database, stockholmDate(event.startsAt))
  const records = await attendanceRecords(database, event.id)
  const joining = await joiningUserIds(database, event.id)
  const users = await database.select({ userId: user.id, name: user.name }).from(user).orderBy(user.name)

  const members = users
    .filter(({ userId }) => inAudience(memberOf(userId), event, now) || joining.has(userId) || records.has(userId))
    .filter(({ userId }) =>
      evaluatePermission(actor, {
        action: "attendance.view",
        context: { ...context, member: memberOf(userId) }
      })
    )
    .map((member) => {
      const record = records.get(member.userId)
      return {
        ...member,
        voice: voiceInTargetedChoir(memberOf(member.userId), event.targets),
        status: record?.status ?? null,
        recordedAt: record?.recordedAt ?? null,
        selfReported: record?.recordedBy === member.userId
      }
    })

  if (!canManage && members.length === 0) return null
  return { members, canEdit: acceptsAttendance(event, now) }
}

/** Who answered Yes or holds a place. */
async function joiningUserIds(database: Database, eventId: string) {
  const answered = await database
    .select({ userId: eventResponse.userId })
    .from(eventResponse)
    .where(and(eq(eventResponse.eventId, eventId), eq(eventResponse.answer, "Yes")))
  const registered = await database
    .select({ userId: eventRegistration.userId })
    .from(eventRegistration)
    .where(and(eq(eventRegistration.eventId, eventId), eq(eventRegistration.status, "Registered")))
  return new Set([...answered, ...registered].map(({ userId }) => userId))
}

async function attendanceRecords(database: Database, eventId: string) {
  const records = await database
    .select({
      userId: eventAttendance.userId,
      status: eventAttendance.status,
      recordedBy: eventAttendance.recordedBy,
      recordedAt: eventAttendance.recordedAt
    })
    .from(eventAttendance)
    .where(eq(eventAttendance.eventId, eventId))

  // An erased User's record stays, but names nobody on the roster.
  return new Map(records.map((record) => [record.userId, record]))
}

/** Shown only when the Event calls a single Choir, since a member may sing another Voice elsewhere. */
function voiceInTargetedChoir({ memberships }: AudienceMember, targets: AttendanceEvent["targets"]) {
  const [target] = targets
  if (targets.length !== 1 || target?.groupType !== GroupType.Choir) return null

  const section = memberships.find(
    ({ groupType, choirId }) => groupType === GroupType.Section && choirId === target.groupId
  )
  return section?.voice ?? null
}

export async function getAttendanceRoster({ database, authorize }: EventsAccess, eventId: string, now = new Date()) {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`)
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    const [row] = await tx.select().from(event).where(eq(event.id, eventId))
    if (!row || !hasAttendance(row, now)) return null

    const facts = await getGroupAuthorizationFacts(tx, actor.userId)
    const targets = await tx
      .select({
        groupId: eventTarget.groupId,
        voiceFamily: eventTarget.voiceFamily,
        voiceCapability: eventTarget.voiceCapability
      })
      .from(eventTarget)
      .where(eq(eventTarget.eventId, row.id))
    return attendanceRoster(tx, { ...row, targets: targetFacts(facts, targets) }, actor, facts, now)
  })
}

import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { stockholmDate } from "@csk-hub/shared/features/events/model"
import { and, eq, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { event, eventAttendance, eventTarget } from "@/core/db/schema/events"
import {
  getGroupAuthorizationFacts,
  listMembershipsOfUser,
  listMembershipsOnDate,
  lockGroupAuthorizationFacts
} from "@/features/org-structure"
import { eventGroupContext, targetFacts, type EventsAccess } from "./access"
import {
  attendanceOpen,
  attendanceReadable,
  canAccessSectionAttendance,
  canSelfReportAttendance
} from "./attendance-policy"
import { type AudienceMembership, inAudience } from "./audience"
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

    const initial = await getGroupAuthorizationFacts(tx, actor.userId)
    const groupIds = [
      ...(observed.organiserGroupId ? [observed.organiserGroupId] : []),
      ...initial.positionAppointments.map(({ contextGroupId }) => contextGroupId)
    ]
    const facts = await lockGroupAuthorizationFacts(tx, { userId: actor.userId, groupIds })
    const [row] = await tx.select().from(event).where(eq(event.id, eventId)).for("share")
    if (!row || row.organiserGroupId !== observed.organiserGroupId) throw new RuleViolation("attendance-not-allowed")
    const stored = await tx
      .select({ groupId: eventTarget.groupId, voiceFamily: eventTarget.voiceFamily })
      .from(eventTarget)
      .where(eq(eventTarget.eventId, eventId))
    const targets = targetFacts(facts, stored)
    const attendanceEvent = { ...row, targets }
    const [subject] = await tx.select({ id: user.id }).from(user).where(eq(user.id, subjectId))
    if (!subject) throw new RuleViolation("attendance-not-allowed")
    const memberships = await listMembershipsOfUser(tx, { userId: subjectId, from: stockholmDate(row.startsAt) })
    if (!attendanceOpen(attendanceEvent, now) || !inAudience(memberships, attendanceEvent, now)) {
      throw new RuleViolation("attendance-not-allowed")
    }

    if (input.kind === "self") {
      const previous = await ownAttendance(tx, eventId, subjectId)
      if (!canSelfReportAttendance(attendanceEvent, memberships, subjectId, previous, now)) {
        throw new RuleViolation("attendance-not-allowed")
      }
    } else if (
      !access.can({
        action: "event.read",
        context: { ...eventGroupContext(facts, row.organiserGroupId), event: row, targets }
      }) &&
      !canAccessSectionAttendance(actor, attendanceEvent, memberships, facts.positionAppointments, facts.groups, now)
    ) {
      throw new RuleViolation("attendance-not-allowed")
    }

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

/** The management roster is evaluated on the event date, not today's choir placement. */
export async function attendanceRoster(
  database: Database,
  attendanceEvent: Pick<
    typeof event.$inferSelect,
    "id" | "type" | "status" | "participationMode" | "startsAt" | "endsAt"
  > & { targets: ReturnType<typeof targetFacts> },
  actor: import("@/core/authz").AuthorizationActor,
  facts: Awaited<ReturnType<typeof getGroupAuthorizationFacts>>,
  canManage: boolean,
  now: Date
) {
  if (!attendanceReadable(attendanceEvent, now)) return null
  if (!canManage && !facts.positionAppointments.some(({ positionCode }) => positionCode === PositionCode.SectionParent))
    return null
  const rows = await listMembershipsOnDate(database, { date: stockholmDate(attendanceEvent.startsAt), groupIds: null })
  const byUser = new Map<string, AudienceMembership[]>()
  for (const { userId, ...membership } of rows) {
    const current = byUser.get(userId) ?? []
    current.push(membership)
    byUser.set(userId, current)
  }
  const records = await database
    .select({
      userId: eventAttendance.userId,
      status: eventAttendance.status,
      recordedBy: eventAttendance.recordedBy,
      recordedAt: eventAttendance.recordedAt
    })
    .from(eventAttendance)
    .where(eq(eventAttendance.eventId, attendanceEvent.id))
  const recorded = new Map(
    records.flatMap((record) => (record.userId === null ? [] : [[record.userId, record] as const]))
  )
  const members = await database.select({ userId: user.id, name: user.name }).from(user).orderBy(user.name)
  const choirId =
    attendanceEvent.targets.length === 1 && attendanceEvent.targets[0]?.groupType === GroupType.Choir
      ? attendanceEvent.targets[0].groupId
      : null
  const visible = members.flatMap((member) => {
    const memberships = byUser.get(member.userId) ?? []
    if (!inAudience(memberships, attendanceEvent, now)) return []
    if (
      !canManage &&
      !canAccessSectionAttendance(actor, attendanceEvent, memberships, facts.positionAppointments, facts.groups, now)
    )
      return []
    const record = recorded.get(member.userId)
    return [
      {
        ...member,
        voice:
          memberships.find((m) => choirId && m.groupType === GroupType.Section && m.choirId === choirId)?.voice ?? null,
        status: record?.status ?? null,
        recordedAt: record?.recordedAt ?? null,
        selfReported: record?.recordedBy === member.userId
      }
    ]
  })
  return canManage || visible.length ? { members: visible, canEdit: attendanceOpen(attendanceEvent, now) } : null
}

export async function getAttendanceRoster({ database, authorize }: EventsAccess, eventId: string, now = new Date()) {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`)
    const access = await authorize(tx)
    const actor = access.requirePermission({ action: "app.access" })
    const [row] = await tx.select().from(event).where(eq(event.id, eventId))
    if (!row || !attendanceReadable({ ...row, targets: [] }, now)) return null
    const facts = await getGroupAuthorizationFacts(tx, actor.userId)
    const stored = await tx
      .select({ groupId: eventTarget.groupId, voiceFamily: eventTarget.voiceFamily })
      .from(eventTarget)
      .where(eq(eventTarget.eventId, row.id))
    const targets = targetFacts(facts, stored)
    const canManage = access.can({
      action: "event.read",
      context: { ...eventGroupContext(facts, row.organiserGroupId), event: row, targets }
    })
    return attendanceRoster(tx, { ...row, targets }, actor, facts, canManage, now)
  })
}

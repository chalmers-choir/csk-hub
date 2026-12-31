import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import {
  collectsParticipation,
  stockholmDate,
  type EventStatus,
  type EventType,
  type ParticipationMode
} from "@csk-hub/shared/features/events/model"
import type { AuthorizationActor, PositionAppointmentAttributes } from "@/core/authz/model"
import { holdsCurrentPosition } from "@/core/authz/current-positions"
import type { AudienceMembership, AudienceTarget } from "./audience"
import { inAudience } from "./audience"

/** Proposed self-report window; keep in one place until the product policy is settled. */
export const SELF_ATTENDANCE_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

type AttendanceEvent = {
  type: EventType
  status: EventStatus
  participationMode: ParticipationMode
  startsAt: Date
  endsAt: Date
  targets: readonly AudienceTarget[]
}

type Recorder = { recordedBy: string | null }

/** Cancelled events keep readable records; only published events admit writes. */
export function attendanceReadable(event: AttendanceEvent, now: Date) {
  return event.status !== "Draft" && collectsParticipation(event.participationMode) && now >= event.startsAt
}
export function attendanceOpen(event: AttendanceEvent, now: Date) {
  return event.status === "Published" && attendanceReadable(event, now)
}

/** A missing record is unknown; only a self-authored record may be changed by its subject. */
export function canSelfReportAttendance(
  event: AttendanceEvent,
  memberships: readonly AudienceMembership[],
  userId: string,
  record: Recorder | null,
  now: Date,
  windowDays = SELF_ATTENDANCE_DAYS
) {
  return (
    attendanceOpen(event, now) &&
    now >= event.endsAt &&
    now.getTime() < event.endsAt.getTime() + windowDays * DAY_MS &&
    inAudience(memberships, event, now) &&
    (record === null || record.recordedBy === userId)
  )
}

/**
 * Section parents have authority in precisely their own section, never all singers
 * of that voice in a different choir. Both the appointment today and the subject's
 * actual section membership on the event's Stockholm start date must match.
 */
export function canAccessSectionAttendance(
  actor: AuthorizationActor,
  event: AttendanceEvent,
  memberships: readonly AudienceMembership[],
  appointments: readonly PositionAppointmentAttributes[],
  groups: readonly { id: string; type: GroupType; active: boolean }[],
  now: Date
) {
  if (
    (event.type !== "Rehearsal" && event.type !== "Concert") ||
    !attendanceReadable(event, now) ||
    !inAudience(memberships, event, now)
  )
    return false
  const eventDate = stockholmDate(event.startsAt)
  const today = stockholmDate(now)
  const sectionAppointments = appointments.filter(({ positionCode }) => positionCode === PositionCode.SectionParent)
  return memberships.some((member) => {
    if (
      member.groupType !== GroupType.Section ||
      member.startDate > eventDate ||
      (member.endDate !== null && member.endDate <= eventDate) ||
      !groups.some(({ id, type, active }) => id === member.groupId && type === GroupType.Section && active)
    )
      return false
    // An unrelated rehearsal (even if its audience contains the subject) cannot
    // grant a section parent authority. Match a target in this exact choir/section.
    const relevant =
      event.targets.length === 0 ||
      event.targets.some(
        (target) =>
          (target.groupId === null ||
            (target.groupType === GroupType.Choir && target.groupId === member.choirId) ||
            (target.groupType === GroupType.Section && target.groupId === member.groupId)) &&
          (target.voiceFamily === null || member.voice?.slice(0, 1) === target.voiceFamily)
      )
    return relevant && holdsCurrentPosition(actor, sectionAppointments, member.groupId, today)
  })
}

import { periodIncludes, stockholmDate } from "@csk-hub/shared/core/dates"
import { GroupType, PositionCode } from "@csk-hub/shared/core/org-structure"
import { collectsParticipation } from "@csk-hub/shared/features/events/model"
import type { AudienceTarget } from "./audience-target"
import { holdsCurrentPosition } from "./current-positions"
import { type AudienceMembership, isOpenTo } from "./event-audience"
import { eventPolicies } from "./event-policies"
import type {
  AttendanceEventAttributes,
  AuthorizationActor,
  AuthorizationPolicies,
  GroupAttributes,
  PermissionContext
} from "./model"

export const attendancePolicies = {
  "attendance.reportOwn": canReportOwnAttendance,
  "attendance.view": canViewAttendance,
  "attendance.record": canRecordAttendance
} satisfies Pick<AuthorizationPolicies, `attendance.${string}` & keyof AuthorizationPolicies>

/** Proposed self-report window; keep in one place until the product policy is settled. */
export const SELF_REPORT_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000

type AttendanceState = Pick<AttendanceEventAttributes, "status" | "participationMode" | "startsAt">

/** Attendance exists once an Event that collects participation has started. A cancelled one keeps its records. */
export function hasAttendance(event: AttendanceState, now: Date): boolean {
  return event.status !== "Draft" && collectsParticipation(event.participationMode) && now >= event.startsAt
}

export function acceptsAttendance(event: AttendanceState, now: Date): boolean {
  return event.status === "Published" && hasAttendance(event, now)
}

/** For a week after the Event, unless someone else has already recorded it. */
function canReportOwnAttendance(
  actor: AuthorizationActor,
  context: PermissionContext["attendance.reportOwn"]
): boolean {
  const { event, targets, member, holdsPlace, ownRecord, now } = context
  if (!event || !acceptsAttendance(event, now)) return false
  if (!holdsPlace && !isOpenTo(member, { ...event, targets }, now)) return false

  const windowEnds = event.endsAt.getTime() + SELF_REPORT_DAYS * DAY_MS
  const isWithinWindow = now >= event.endsAt && now.getTime() < windowEnds
  const wasRecordedByOther = ownRecord !== null && ownRecord.recordedBy !== actor.userId
  return isWithinWindow && !wasRecordedByOther
}

function canRecordAttendance(actor: AuthorizationActor, context: PermissionContext["attendance.record"]): boolean {
  const { event, now } = context
  return event !== null && acceptsAttendance(event, now) && canViewAttendance(actor, context)
}

/** Whoever manages the Event sees everyone who may take part, and a Stämförälder the singers in their own Section. */
function canViewAttendance(actor: AuthorizationActor, context: PermissionContext["attendance.view"]): boolean {
  const { event, targets, member, holdsPlace, now } = context
  if (!event || !hasAttendance(event, now)) return false
  if (!holdsPlace && !isOpenTo(member, { ...event, targets }, now)) return false

  return eventPolicies["event.manage"](actor, context) || isMembersSectionParent(actor, event, context)
}

/**
 * The actor must be Stämförälder today, and the member must have been in that same Section on the day of the Event.
 * The same Voice in another Choir gives no authority.
 */
function isMembersSectionParent(
  actor: AuthorizationActor,
  event: AttendanceEventAttributes,
  { targets, groups, positionAppointments, member, now }: PermissionContext["attendance.view"]
): boolean {
  if (event.type !== "Rehearsal" && event.type !== "Concert") return false

  const eventDay = stockholmDate(event.startsAt)
  const today = stockholmDate(now)
  const isForEveryone = event.audienceAll && targets.length === 0
  const sectionParentAppointments = positionAppointments.filter(
    ({ positionCode }) => positionCode === PositionCode.SectionParent
  )

  return member.memberships
    .filter((membership) => membership.groupType === GroupType.Section && periodIncludes(membership, eventDay))
    .filter((section) => isActiveSection(groups, section.groupId))
    .filter((section) => isForEveryone || isSectionCalled(section, targets, member.voiceCapabilities))
    .some((section) => holdsCurrentPosition(actor, sectionParentAppointments, section.groupId, today))
}

function isActiveSection(groups: readonly GroupAttributes[], groupId: string): boolean {
  return groups.some(({ id, type, active }) => id === groupId && type === GroupType.Section && active)
}

/** Whether the Event calls this very Section, by itself, through its Choir or by Voice. Other Groups don't count. */
function isSectionCalled(
  section: AudienceMembership,
  targets: readonly AudienceTarget[],
  capabilities: PermissionContext["attendance.view"]["member"]["voiceCapabilities"]
): boolean {
  return targets.some(({ groupId, groupType, voiceFamily, voiceCapability, pastGroupType }) => {
    if (pastGroupType) return false
    const callsItsChoir = groupType === GroupType.Choir && groupId === section.choirId
    const callsTheSection = groupType === GroupType.Section && groupId === section.groupId
    const isInScope = groupId === null || callsItsChoir || callsTheSection
    const singsVoice = voiceFamily === null || section.voice?.slice(0, 1) === voiceFamily

    return isInScope && singsVoice && (!voiceCapability || capabilities?.includes(voiceCapability) === true)
  })
}

import { audienceStatus, type MembershipSelection, type Visibility } from "@csk-hub/shared/shared/visibility"
import { type IsoDate, periodIncludes, stockholmDate } from "@csk-hub/shared/core/dates"
import { GroupType } from "@csk-hub/shared/core/org-structure"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import {
  type AudienceTarget,
  countsTowardsTargets,
  isInPastCommittee,
  matchesTarget,
  type VoiceDivision
} from "./audience-target"

// Computed from Targets, dated Memberships and Association membership status as of the Event's start date, never stored. Pure so
// every Target shape can be tested without a database. Positions and permission roles play no part.

export type AudienceMembership = {
  groupId: string
  groupName?: string | null
  groupType: GroupType
  /** The Choir the group belongs to; null for a CSK-wide group, a Choir among them. */
  choirId: string | null
  /** Set exactly on a Section Membership. */
  voice: VoiceDivision | null
  /** The year of an annual Group. */
  organisationYear?: number | null
  archivedOn?: IsoDate | null
  startDate: IsoDate
  /** Exclusive end boundary; null means unbounded. */
  endDate: IsoDate | null
}

/** What decides whether someone is in an Audience. Without periods they have no Association membership. */
export type AudienceMember = {
  voiceCapabilities?: readonly VoiceDivision[]
  memberships: readonly AudienceMembership[]
  associationPeriods: readonly { status: AssociationStatus; startDate: IsoDate; endDate: IsoDate | null }[]
}

export type AudienceEvent = {
  startsAt: Date
  /** Everyone in CSK may see it. Without Targets it is for them too. */
  audienceAll: boolean
  /** Only matters when everyone may see it. */
  includeFormer: boolean
  visibility?: Visibility | null
  /** The statuses it is for. Null on Events from before the choice, which keep their original rules. */
  audienceMembership?: MembershipSelection | null
  targets: readonly AudienceTarget[]
}

/**
 * Whether the Event is for someone, so that they are asked to answer and counted when they don't. It is for whoever
 * matches one of its Targets, or without Targets for all of CSK, and has one of the chosen membership statuses.
 * Never use this to decide who may see an Event or take part in it: `isOpenTo` does that, and takes the same `now`.
 */
export function inAudience(member: AudienceMember, event: AudienceEvent, now?: Date): boolean {
  const { audienceMembership, audienceAll, targets } = event
  if (!audienceMembership)
    return targets.length > 0 ? matchesTargets(member, event, now) : isOpenToEveryone(member, event)
  if (!audienceMembership[audienceStatus(statusOnDay(member, event))]) return false
  return targets.length > 0 ? matchesTargets(member, event, now) : audienceAll
}

/**
 * Whether someone may see the Event once it is published, and answer or register: its Audience, whoever its visibility
 * adds, and everyone in CSK when an Event with Targets says so. Everyone leaves out Former members unless the Event
 * includes them, but never someone it is for. With neither Targets nor everyone it is open to nobody.
 *
 * Memberships and status count on the day the Event starts, in Stockholm time. Pass `now` when deciding on access:
 * until the Event starts, a Membership that has already ended then gives none. From the start on it does again, so
 * someone who took part keeps their access after leaving.
 */
export function isOpenTo(member: AudienceMember, event: AudienceEvent, now?: Date): boolean {
  if (inAudience(member, event, now)) return true
  if (event.targets.length > 0 && isOpenToEveryone(member, event)) return true
  const visibility = event.visibility
  const status = statusOnDay(member, event)
  if (!visibility || !status || !visibility[status]) return false
  return (
    visibility.csk ||
    countingMemberships(member, event, now).some(
      (m) => m.groupType === GroupType.Choir && visibility.choirs.some((name) => name === m.groupName)
    )
  )
}

function isOpenToEveryone(member: AudienceMember, event: AudienceEvent): boolean {
  return event.audienceAll && (event.includeFormer || statusOnDay(member, event) !== "former")
}

function countingMemberships(member: AudienceMember, event: AudienceEvent, now?: Date) {
  const eventDay = stockholmDate(event.startsAt)
  let counting = member.memberships.filter((membership) => countsTowardsTargets(membership, eventDay))

  if (now && now < event.startsAt) {
    const today = stockholmDate(now)
    counting = counting.filter(
      (membership) =>
        membership.endDate === null || membership.endDate > today || isInPastCommittee(membership, eventDay)
    )
  }

  return counting
}

function matchesTargets(member: AudienceMember, event: AudienceEvent, now?: Date): boolean {
  const eventDay = stockholmDate(event.startsAt)
  const counting = countingMemberships(member, event, now).map((membership) => ({
    ...membership,
    isPast: isInPastCommittee(membership, eventDay)
  }))
  return event.targets.some((target) => matchesTarget(target, counting, member.voiceCapabilities))
}

/** The current period has no end, so a coming day has the status of today. */
function statusOnDay({ associationPeriods }: AudienceMember, { startsAt }: AudienceEvent) {
  const day = stockholmDate(startsAt)
  return associationPeriods.find((period) => periodIncludes(period, day))?.status
}

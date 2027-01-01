import { type IsoDate, periodIncludes, stockholmDate } from "@csk-hub/shared/core/dates"
import { type GroupType } from "@csk-hub/shared/core/org-structure"
import type { AssociationStatus } from "@csk-hub/shared/features/user-management/association"
import { type AudienceTarget, matchesTarget, type VoiceDivision } from "./audience-target"

// Computed from Targets, dated Memberships and Association membership status as of the Event's start date, never stored. Pure so
// every Target shape can be tested without a database. Positions and permission roles play no part.

export type AudienceMembership = {
  groupId: string
  groupType: GroupType
  /** The Choir the group belongs to; null for a CSK-wide group, a Choir among them. */
  choirId: string | null
  /** Set exactly on a Section Membership. */
  voice: VoiceDivision | null
  startDate: IsoDate
  /** Exclusive end boundary; null means unbounded. */
  endDate: IsoDate | null
}

/** What decides whether someone is in an Audience. Without periods they have no Association membership. */
export type AudienceMember = {
  memberships: readonly AudienceMembership[]
  associationPeriods: readonly { status: AssociationStatus; startDate: IsoDate; endDate: IsoDate | null }[]
}

export type AudienceEvent = {
  startsAt: Date
  audienceAll: boolean
  /** Only matters when it is for everyone. */
  includeFormer: boolean
  targets: readonly AudienceTarget[]
}

/**
 * Whether someone is in the Event's Audience. One for everyone in CSK leaves out Former members unless it
 * includes them, and any other is for whoever matches one of its Targets. Without any it is for nobody.
 *
 * Memberships and status count on the day the Event starts, in Stockholm time. Pass `now` when deciding who may see the Event:
 * until it starts, a Membership that has already ended then gives no access. From the start on it does again, so
 * someone who took part keeps their access after leaving.
 */
export function inAudience(member: AudienceMember, event: AudienceEvent, now?: Date): boolean {
  const eventDay = stockholmDate(event.startsAt)
  if (event.audienceAll) return event.includeFormer || !isFormerOn(member, eventDay)

  let counting = member.memberships.filter((membership) => periodIncludes(membership, eventDay))

  if (now && now < event.startsAt) {
    const today = stockholmDate(now)
    counting = counting.filter(({ endDate }) => endDate === null || endDate > today)
  }

  return event.targets.some((target) => matchesTarget(target, counting))
}

/** The current period has no end, so a coming day has the status of today. */
function isFormerOn({ associationPeriods }: AudienceMember, day: IsoDate): boolean {
  return associationPeriods.some((period) => period.status === "former" && periodIncludes(period, day))
}

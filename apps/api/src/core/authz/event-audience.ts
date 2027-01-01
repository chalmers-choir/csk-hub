import { type IsoDate, periodIncludes, stockholmDate } from "@csk-hub/shared/core/dates"
import { type GroupType } from "@csk-hub/shared/core/org-structure"
import { type AudienceTarget, matchesTarget, type VoiceDivision } from "./audience-target"

// Computed from Targets and dated Memberships as of the Event's start date, never stored. Pure so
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

export type AudienceEvent = { startsAt: Date; targets: readonly AudienceTarget[] }

/**
 * Whether a User with these Memberships is in the Event's Audience. An Event without Targets is for every User,
 * and one with several is for whoever matches any of them.
 *
 * Memberships count on the day the Event starts, in Stockholm time. Pass `now` when deciding who may see the Event:
 * until it starts, a Membership that has already ended then gives no access. From the start on it does again, so
 * someone who took part keeps their access after leaving.
 */
export function inAudience(
  memberships: readonly AudienceMembership[],
  event: AudienceEvent,
  now?: Date,
  capabilities: readonly VoiceDivision[] = []
): boolean {
  if (event.targets.length === 0) return true

  const eventDay = stockholmDate(event.startsAt)
  let counting = memberships.filter((membership) => periodIncludes(membership, eventDay))

  if (now && now < event.startsAt) {
    const today = stockholmDate(now)
    counting = counting.filter(({ endDate }) => endDate === null || endDate > today)
  }

  return event.targets.some((target) => matchesTarget(target, counting, capabilities))
}

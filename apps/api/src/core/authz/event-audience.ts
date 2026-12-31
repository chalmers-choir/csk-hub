import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import { GroupType, periodIncludes } from "@csk-hub/shared/core/org-structure"
import type { voice } from "@/core/db/schema/voice"

type VoiceDivision = Exclude<(typeof voice.enumValues)[number], VoiceFamily>
type VoiceFamily = Extract<(typeof voice.enumValues)[number], "S" | "A" | "T" | "B">
type IsoDate = string

const stockholmDay = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })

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

export type AudienceTarget = {
  groupId: string | null
  /** The type of `groupId`'s group, which decides the Sections a Voice family is looked for in. */
  groupType: GroupType | null
  voiceFamily: VoiceFamily | null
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
export function inAudience(memberships: readonly AudienceMembership[], event: AudienceEvent, now?: Date): boolean {
  if (event.targets.length === 0) return true

  const eventDay = stockholmDay.format(event.startsAt)
  let counting = memberships.filter((membership) => periodIncludes(membership, eventDay))

  if (now && now < event.startsAt) {
    const today = stockholmDay.format(now)
    counting = counting.filter(({ endDate }) => endDate === null || endDate > today)
  }

  return event.targets.some((target) => matchesTarget(target, counting))
}

/** The Group and the Voice family must both match when a Target names both. */
function matchesTarget(target: AudienceTarget, memberships: readonly AudienceMembership[]): boolean {
  const isInGroup = target.groupId === null || memberships.some(({ groupId }) => groupId === target.groupId)
  const singsVoice =
    target.voiceFamily === null || memberships.some((membership) => singsTargetVoice(membership, target))

  return isInGroup && singsVoice
}

function singsTargetVoice(membership: AudienceMembership, target: AudienceTarget): boolean {
  if (membership.groupType !== GroupType.Section) return false

  const singsVoiceFamily = membership.voice?.slice(0, 1) === target.voiceFamily
  return singsVoiceFamily && isSectionWithin(membership, target)
}

/** A Choir covers its own Sections, and a Section only itself. Any other Group takes singers from every Section. */
function isSectionWithin(section: AudienceMembership, target: AudienceTarget): boolean {
  if (target.groupId === null) return true
  if (target.groupType === GroupType.Choir) return section.choirId === target.groupId
  if (target.groupType === GroupType.Section) return section.groupId === target.groupId
  return true
}

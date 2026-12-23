import { timeZone } from "@csk-hub/shared/core/i18n/time-zone"
import type { GroupType } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision, VoiceFamily } from "@csk-hub/shared/features/voice/model"

type IsoDate = string
const eventDay = new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
function eventMembershipDate(instant: Date): string {
  return eventDay.format(instant)
}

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
  voiceCapability?: VoiceDivision | null
}

export type AudienceEvent = { startsAt: Date; targets: readonly AudienceTarget[] }

/**
 * When now is supplied, Memberships whose end has passed stop granting future Event access.
 * At or after startsAt, historical Memberships apply, including for multi-day Events.
 * Omitting now computes the audience at Event start without the future-view gate.
 *
 * A scoped Target requires Membership on the Event's Stockholm start date, alongside any
 * Voice criterion. An assigned Voice family uses Section Memberships in scope. A Voice
 * capability uses the User's current declaration, including after the Event begins.
 */
export function inAudience(
  memberships: readonly AudienceMembership[],
  event: AudienceEvent,
  now?: Date,
  capabilities: readonly VoiceDivision[] = []
): boolean {
  if (event.targets.length === 0) return true
  const day = eventMembershipDate(event.startsAt)
  const active = memberships.filter(
    (membership) =>
      isActiveOn(membership, day) &&
      (!now || event.startsAt <= now || membership.endDate === null || membership.endDate > eventMembershipDate(now))
  )
  return event.targets.some((target) => matches(target, active, capabilities))
}

function isActiveOn(membership: AudienceMembership, day: IsoDate) {
  return membership.startDate <= day && (membership.endDate === null || membership.endDate > day)
}

function matches(
  target: AudienceTarget,
  active: readonly AudienceMembership[],
  capabilities: readonly VoiceDivision[]
) {
  const groupOk = target.groupId === null || active.some(({ groupId }) => groupId === target.groupId)
  const voiceOk =
    target.voiceFamily === null ||
    active.some(
      (membership) =>
        membership.groupType === "section" &&
        membership.voice !== null &&
        membership.voice.slice(0, 1) === target.voiceFamily &&
        inScope(membership, target)
    )
  return groupOk && voiceOk && (!target.voiceCapability || capabilities.includes(target.voiceCapability))
}

function inScope(sectionMembership: AudienceMembership, target: AudienceTarget) {
  if (target.groupId === null) return true
  if (target.groupType === "choir") return sectionMembership.choirId === target.groupId
  if (target.groupType === "section") return sectionMembership.groupId === target.groupId
  return true
}

import { type IsoDate, periodIncludes } from "@csk-hub/shared/core/dates"
import { type CommitteeEnd, GroupType, isPastCommittee, type PastGroupType } from "@csk-hub/shared/core/org-structure"
import type { voice } from "@/core/db/schema/voice"

type Voice = (typeof voice.enumValues)[number]
export type VoiceFamily = Extract<Voice, "S" | "A" | "T" | "B">
export type VoiceDivision = Exclude<Voice, VoiceFamily>

/** One rule for who a Post or an Event is for: an optional Group and an optional assigned Voice family or current capability. */
export type AudienceTarget = {
  groupId: string | null
  /** The type of `groupId`'s group, which decides the Sections a Voice family is looked for in. */
  groupType: GroupType | null
  voiceFamily: VoiceFamily | null
  voiceCapability?: VoiceDivision | null
  /** In place of the rest: every committee of the type that is over. */
  pastGroupType?: PastGroupType | null
  /** With `pastGroupType`, the sitting committee too. */
  includesSitting?: boolean
}

type TargetedMembership = {
  groupId: string
  groupType: GroupType | null
  choirId: string | null
  voice: Voice | null
  /** Whether the committee is over, so that this makes someone a patet. */
  isPast: boolean
}

type DatedMembership = Omit<CommitteeEnd, "type"> & {
  groupType?: GroupType
  startDate: IsoDate
  endDate: IsoDate | null
}

/**
 * Whether a Membership counts towards a Target on the day: while it lasts, and in a committee also once that is
 * over, which is how a Post or Event reaches its pateter.
 */
export function countsTowardsTargets(membership: DatedMembership, day: IsoDate) {
  return periodIncludes(membership, day) || isInPastCommittee(membership, day)
}

export function isInPastCommittee({ groupType, ...end }: Omit<DatedMembership, "startDate" | "endDate">, day: IsoDate) {
  return isPastCommittee({ ...end, type: groupType }, day)
}

/** The Group and the Voice criterion must both match when a Target names both. */
export function matchesTarget(
  target: AudienceTarget,
  memberships: readonly TargetedMembership[],
  capabilities: readonly VoiceDivision[] = []
): boolean {
  if (target.pastGroupType) return memberships.some((membership) => isInCommitteesOf(membership, target))

  const isInGroup = target.groupId === null || memberships.some(({ groupId }) => groupId === target.groupId)
  const singsVoice =
    target.voiceFamily === null || memberships.some((membership) => singsTargetVoice(membership, target))

  return isInGroup && singsVoice && (!target.voiceCapability || capabilities.includes(target.voiceCapability))
}

function isInCommitteesOf({ groupType, isPast }: TargetedMembership, target: AudienceTarget): boolean {
  return groupType === target.pastGroupType && (isPast || target.includesSitting === true)
}

/** What someone sings comes from their Section, never from the voices they say they can sing. */
function singsTargetVoice(membership: TargetedMembership, target: AudienceTarget): boolean {
  if (membership.groupType !== GroupType.Section) return false

  const singsVoiceFamily = membership.voice?.slice(0, 1) === target.voiceFamily
  return singsVoiceFamily && isSectionWithin(membership, target)
}

/** A Choir covers its own Sections, and a Section only itself. Any other Group takes singers from every Section. */
function isSectionWithin(section: TargetedMembership, target: AudienceTarget): boolean {
  if (target.groupId === null) return true
  if (target.groupType === GroupType.Choir) return section.choirId === target.groupId
  if (target.groupType === GroupType.Section) return section.groupId === target.groupId
  return true
}

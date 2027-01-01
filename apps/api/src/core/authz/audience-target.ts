import { type IsoDate, periodIncludes } from "@csk-hub/shared/core/dates"
import {
  type CommitteeEnd,
  type GroupType,
  isPastCommittee,
  type PastGroupType
} from "@csk-hub/shared/core/org-structure"
import type { voice } from "@/core/db/schema/voice"

type Voice = (typeof voice.enumValues)[number]
export type VoiceDivision = Exclude<Voice, "S" | "A" | "T" | "B">

/** One rule for who a Post or an Event is for. It names one thing: a Group, a Voice capability or a kind of past committee. */
export type AudienceTarget = {
  groupId: string | null
  /** The type of `groupId`'s group. */
  groupType: GroupType | null
  voiceCapability?: VoiceDivision | null
  /** Every committee of the type that is over. */
  pastGroupType?: PastGroupType | null
  /** With `pastGroupType`, the sitting committee too. */
  includesSitting?: boolean
}

type TargetedMembership = {
  groupId: string
  groupType: GroupType | null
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

/** A Target that names nothing matches nobody. */
export function matchesTarget(
  { groupId, voiceCapability, pastGroupType, includesSitting }: Omit<AudienceTarget, "groupType">,
  memberships: readonly TargetedMembership[],
  capabilities: readonly VoiceDivision[] = []
): boolean {
  if (pastGroupType) {
    return memberships.some(({ groupType, isPast }) => groupType === pastGroupType && (isPast || includesSitting))
  }
  if (voiceCapability) return capabilities.includes(voiceCapability)
  return memberships.some((membership) => membership.groupId === groupId)
}

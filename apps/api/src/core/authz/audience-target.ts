import { GroupType } from "@csk-hub/shared/core/org-structure"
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
}

type TargetedMembership = {
  groupId: string
  groupType: GroupType | null
  choirId: string | null
  voice: Voice | null
}

/** The Group and the Voice criterion must both match when a Target names both. */
export function matchesTarget(
  target: AudienceTarget,
  memberships: readonly TargetedMembership[],
  capabilities: readonly VoiceDivision[] = []
): boolean {
  const isInGroup = target.groupId === null || memberships.some(({ groupId }) => groupId === target.groupId)
  const singsVoice =
    target.voiceFamily === null || memberships.some((membership) => singsTargetVoice(membership, target))

  return isInGroup && singsVoice && (!target.voiceCapability || capabilities.includes(target.voiceCapability))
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

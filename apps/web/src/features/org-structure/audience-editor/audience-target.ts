import type { GroupType, PastGroupType } from "@csk-hub/shared/core/org-structure"
import type { VoiceDivision } from "@csk-hub/shared/features/voice/model"

/** A Group, a Voice capability, or every past committee of a type. */
export type AudienceTarget = {
  groupId: string | null
  voiceCapability: VoiceDivision | null
  pastGroupType: PastGroupType | null
  /** With `pastGroupType`, the sitting committee too. */
  includesSitting: boolean
}

export const NO_TARGET: AudienceTarget = {
  groupId: null,
  voiceCapability: null,
  pastGroupType: null,
  includesSitting: false
}

export type AudienceGroup = {
  value: string
  label: string
  type: GroupType
  /** The last year of a committee that is over, so that it stands for its pateter. */
  pastYear?: number
  /** Names a Group that can't be chosen now. An audience that already has it keeps it. */
  unavailableLabel?: string
}

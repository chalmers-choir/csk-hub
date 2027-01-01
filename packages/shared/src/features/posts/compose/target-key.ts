import type { PastGroupType } from "../../../core/org-structure"
import type { VoiceDivision, VoiceFamily } from "../../voice/model"

export function postTargetKey(target: {
  groupId: string | null
  voiceFamily: VoiceFamily | null
  voiceCapability?: VoiceDivision | null
  pastGroupType?: PastGroupType | null
  includesSitting?: boolean
}) {
  return JSON.stringify([
    target.groupId,
    target.voiceFamily,
    target.voiceCapability ?? null,
    target.pastGroupType ?? null,
    target.includesSitting ?? false
  ])
}

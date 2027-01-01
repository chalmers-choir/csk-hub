import type { VoiceDivision, VoiceFamily } from "../../voice/model"

export function postTargetKey(target: {
  groupId: string | null
  voiceFamily: VoiceFamily | null
  voiceCapability?: VoiceDivision | null
}) {
  return JSON.stringify([target.groupId, target.voiceFamily, target.voiceCapability ?? null])
}

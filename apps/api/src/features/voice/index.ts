export type { Voice, VoiceDivision, VoiceFamily } from "@csk-hub/shared/features/voice/model"
export {
  addVoiceCapability,
  listVoiceCapabilities,
  listVoiceCapabilitiesByUser,
  lockVoiceCapabilityAudience,
  type SetVoiceCapabilitiesResult,
  setVoiceCapabilities
} from "./capabilities"

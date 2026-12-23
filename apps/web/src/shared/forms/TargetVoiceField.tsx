import {
  isVoiceDivision,
  VOICE_DIVISIONS,
  VOICE_FAMILIES,
  type VoiceDivision,
  type VoiceFamily
} from "@csk-hub/shared/features/voice/model"
import { SelectField } from "./fields"

type VoiceCriterion = { voiceFamily: VoiceFamily | null; voiceCapability: VoiceDivision | null }

export function TargetVoiceField({
  label,
  anyVoiceLabel,
  value,
  capabilityLabel,
  onChange,
  disabled,
  invalid
}: {
  label: string
  anyVoiceLabel: string
  value: string
  capabilityLabel: (voice: VoiceDivision) => string
  onChange: (criterion: VoiceCriterion) => void
  disabled?: boolean
  invalid?: boolean
}) {
  return (
    <SelectField
      label={label}
      value={value}
      invalid={invalid}
      disabled={disabled}
      options={[
        { value: "", label: anyVoiceLabel },
        ...VOICE_FAMILIES.map((voice) => ({ value: voice, label: voice })),
        ...VOICE_DIVISIONS.map((voice) => ({ value: voice, label: capabilityLabel(voice) }))
      ]}
      onValueChange={(voice) =>
        onChange({
          voiceFamily: VOICE_FAMILIES.find((family) => family === voice) ?? null,
          voiceCapability: isVoiceDivision(voice) ? voice : null
        })
      }
    />
  )
}

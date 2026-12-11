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
  capabilityTargetsEnabled,
  capabilityLabel,
  onChange,
  disabled,
  invalid
}: {
  label: string
  anyVoiceLabel: string
  value: string
  capabilityTargetsEnabled: boolean
  capabilityLabel: (voice: VoiceDivision) => string
  onChange: (criterion: VoiceCriterion) => void
  disabled?: boolean
  invalid?: boolean
}) {
  const divisions = capabilityTargetsEnabled ? VOICE_DIVISIONS : isVoiceDivision(value) ? [value] : []
  return (
    <SelectField
      label={label}
      value={value}
      invalid={invalid}
      disabled={disabled}
      options={[
        { value: "", label: anyVoiceLabel },
        ...VOICE_FAMILIES.map((voice) => ({ value: voice, label: voice })),
        ...divisions.map((voice) => ({ value: voice, label: capabilityLabel(voice) }))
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

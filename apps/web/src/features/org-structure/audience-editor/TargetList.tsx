import {
  isVoiceDivision,
  VOICE_DIVISIONS,
  VOICE_FAMILIES,
  type VoiceFamily,
  type VoiceDivision
} from "@csk-hub/shared/features/voice/model"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { Plus, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import { type ComponentProps, useId } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import { SelectField } from "@/shared/forms/Fields"
import { useRowKeys } from "@/shared/hooks/use-row-keys"
import { Button } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { blurIn, springs } from "@/shared/ui/motion"

/** A Group, a Voice criterion, or both. Null stands for any. */
export type AudienceTarget = {
  groupId: string | null
  voiceFamily: VoiceFamily | null
  voiceCapability: VoiceDivision | null
}

type GroupOption = { value: string; label: string; disabled?: boolean }

export type TargetFieldsProps = {
  /** What a row can choose from. A chosen Group that is no longer allowed comes along disabled. */
  groupOptions: (target: AudienceTarget) => GroupOption[]
  maxTargets: number
  /** The rows refused for naming neither a Group nor a Voice. */
  incompleteTargets?: readonly number[]
}

const contentSwap = { ...blurIn, transition: springs.morph }

/** The chosen Groups and Voices, one row each. */
export function TargetList({
  targets,
  onChange,
  groupOptions,
  maxTargets,
  incompleteTargets,
  ref
}: TargetFieldsProps & {
  targets: AudienceTarget[]
  onChange: (targets: AudienceTarget[]) => void
  ref?: ComponentProps<typeof motion.fieldset>["ref"]
}) {
  const t = useTranslations("Audience")
  const rows = useRowKeys(targets.length)

  return (
    <motion.fieldset ref={ref} {...contentSwap} className="relative flex flex-col gap-3">
      <legend className="mb-2 text-sm font-medium">{t("targets")}</legend>
      <AnimatePresence initial={false} mode="popLayout">
        {targets.map((target, index) => (
          <TargetRow
            key={rows.keys[index]}
            number={index + 1}
            target={target}
            groupOptions={groupOptions(target)}
            invalid={
              Boolean(incompleteTargets?.includes(index)) &&
              !target.groupId &&
              !target.voiceFamily &&
              !target.voiceCapability
            }
            onChange={(change) => onChange(targets.map((row, at) => (at === index ? { ...row, ...change } : row)))}
            onRemove={() => {
              rows.remove(index)
              onChange(targets.filter((_, at) => at !== index))
            }}
          />
        ))}
      </AnimatePresence>
      <motion.div layout transition={springs.morph}>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={targets.length >= maxTargets}
          onClick={() => {
            rows.add()
            onChange([...targets, { groupId: null, voiceFamily: null, voiceCapability: null }])
          }}
        >
          <Plus aria-hidden="true" />
          {t("addTarget")}
        </Button>
      </motion.div>
    </motion.fieldset>
  )
}

function TargetRow({
  number,
  target,
  groupOptions,
  invalid,
  onChange,
  onRemove,
  ref
}: {
  number: number
  target: AudienceTarget
  groupOptions: GroupOption[]
  invalid: boolean
  onChange: (change: Partial<AudienceTarget>) => void
  onRemove: () => void
  ref?: ComponentProps<typeof motion.div>["ref"]
}) {
  const t = useTranslations("Audience")
  const capabilityLabel = useVoiceCapabilityLabel()
  const formatValidation = useValidationMessage()
  const errorId = useId()
  const isLocked = groupOptions.some(({ value, disabled }) => disabled && value === target.groupId)

  return (
    <motion.div
      ref={ref}
      layout
      {...contentSwap}
      role="group"
      aria-describedby={invalid ? errorId : undefined}
      className="flex flex-col gap-2"
    >
      <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto]">
        <SelectField
          label={t("targetGroup", { number })}
          invalid={invalid}
          value={target.groupId ?? ""}
          options={[{ value: "", label: t("anyGroup") }, ...groupOptions]}
          onValueChange={(groupId) => onChange({ groupId: groupId || null })}
        />
        <SelectField
          label={t("targetVoice")}
          invalid={invalid}
          value={target.voiceCapability ?? target.voiceFamily ?? ""}
          disabled={isLocked}
          options={[
            { value: "", label: t("anyVoice") },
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
        <Button type="button" variant="ghost" size="icon" aria-label={t("removeTarget", { number })} onClick={onRemove}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <FieldError id={errorId}>
        {invalid ? formatValidation({ message: validationMessageIds.audienceTargetIncomplete }) : undefined}
      </FieldError>
    </motion.div>
  )
}

import type { PostAudienceTarget } from "@csk-hub/api-client"
import { useVoiceCapabilityLabel } from "@/core/i18n/voice-capability"
import { TargetVoiceField } from "@/shared/forms/TargetVoiceField"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { AnimatePresence, motion } from "motion/react"
import { type ComponentProps, useId } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import { SelectField } from "@/shared/forms/Fields"
import { Button } from "@/shared/ui/base/button"
import { FieldError } from "@/shared/ui/base/field"
import { blurIn, springs } from "@/shared/ui/motion"
import { type ComposeGroup, isIncomplete } from "./post-address"

export type TargetRow = PostAudienceTarget & { key: string }

const MAX_TARGETS = 100
const contentSwap = { ...blurIn, transition: springs.morph }

/** The Groups and Voices a Post goes to, one row each. */
export function AudienceTargets({
  rows,
  onChange,
  groups,
  allowedGroupIds,
  targetErrors,
  ref
}: {
  rows: TargetRow[]
  onChange: (rows: TargetRow[]) => void
  groups: ComposeGroup[]
  /** The Groups the chosen publisher may address. */
  allowedGroupIds: string[]
  targetErrors?: readonly number[]
  ref?: ComponentProps<typeof motion.fieldset>["ref"]
}) {
  const t = useTranslations("Posts")

  function change(key: string, target: Partial<PostAudienceTarget>) {
    onChange(rows.map((row) => (row.key === key ? { ...row, ...target } : row)))
  }

  return (
    <motion.fieldset ref={ref} {...contentSwap} className="relative flex flex-col gap-3">
      <legend className="mb-2 text-sm font-medium">{t("audienceTargets")}</legend>
      <AnimatePresence initial={false} mode="popLayout">
        {rows.map((row, index) => (
          <TargetFields
            key={row.key}
            number={index + 1}
            target={row}
            groups={groups}
            allowedGroupIds={allowedGroupIds}
            invalid={Boolean(targetErrors?.includes(index)) && isIncomplete(row)}
            onChange={(target) => change(row.key, target)}
            onRemove={() => onChange(rows.filter(({ key }) => key !== row.key))}
          />
        ))}
      </AnimatePresence>
      <motion.div layout transition={springs.morph}>
        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={rows.length >= MAX_TARGETS}
          onClick={() =>
            onChange([...rows, { key: crypto.randomUUID(), groupId: null, voiceFamily: null, voiceCapability: null }])
          }
        >
          {t("addTarget")}
        </Button>
      </motion.div>
    </motion.fieldset>
  )
}

function TargetFields({
  number,
  target,
  groups,
  allowedGroupIds,
  invalid,
  onChange,
  onRemove,
  ref
}: {
  number: number
  target: PostAudienceTarget
  groups: ComposeGroup[]
  allowedGroupIds: string[]
  invalid: boolean
  onChange: (target: Partial<PostAudienceTarget>) => void
  onRemove: () => void
  ref?: ComponentProps<typeof motion.div>["ref"]
}) {
  const t = useTranslations("Posts")
  const capabilityLabel = useVoiceCapabilityLabel()
  const formatValidation = useValidationMessage()
  const errorId = useId()
  const isAllowed = (group: ComposeGroup) => allowedGroupIds.includes(group.id)
  // A Group chosen earlier stays readable once the publisher may no longer address it.
  const unavailable = groups.find((group) => group.id === target.groupId && !isAllowed(group))

  const groupOptions = [
    { value: "", label: t("allCsk") },
    ...groups.filter(isAllowed).map(({ id, name }) => ({ value: id, label: name }))
  ]
  const unavailableOptions = unavailable
    ? [
        {
          value: unavailable.id,
          label: t(unavailable.active ? "targetNoLongerAvailable" : "archivedGroup", { name: unavailable.name }),
          disabled: true
        }
      ]
    : []

  return (
    <motion.div
      ref={ref}
      layout
      {...contentSwap}
      role="group"
      aria-describedby={invalid ? errorId : undefined}
      className="flex flex-col gap-2"
    >
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_10rem_auto]">
        <SelectField
          label={t("targetGroup", { number })}
          invalid={invalid}
          value={target.groupId ?? ""}
          options={[...groupOptions, ...unavailableOptions]}
          onValueChange={(groupId) => onChange({ groupId: groupId || null })}
        />
        <TargetVoiceField
          label={t("targetVoice")}
          anyVoiceLabel={t("anyVoice")}
          invalid={invalid}
          value={target.voiceCapability ?? target.voiceFamily ?? ""}
          disabled={Boolean(unavailable)}
          capabilityLabel={capabilityLabel}
          onChange={onChange}
        />
        <Button type="button" variant="ghost" onClick={onRemove}>
          {t("removeTarget", { number })}
        </Button>
      </div>
      <FieldError id={errorId}>
        {invalid ? formatValidation({ message: validationMessageIds.audienceTargetIncomplete }) : undefined}
      </FieldError>
    </motion.div>
  )
}

import { useId } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { RadioGroup, RadioGroupItem } from "@/shared/ui/base/radio-group"
import { AnimatePresence } from "motion/react"
import { type AudienceTarget, type TargetFieldsProps, TargetList } from "./TargetList"

export type { AudienceTarget }

export type AudienceValue = {
  /** Blank until someone chooses, for an editor that must not suggest everyone. */
  kind: "all" | "targets" | ""
  /** Only counts with everyone, which otherwise leaves out Former members. */
  includeFormer: boolean
  /** Kept while everyone is chosen, so that changing back loses nothing. */
  targets: AudienceTarget[]
}

/**
 * Who a Post or an Event is for: everyone in CSK, or chosen Groups and Voices. The rows keep their own keys, so
 * remount it with a new `key` when the Targets change from outside.
 */
export function AudienceEditor({
  value,
  onChange,
  error,
  ...targetProps
}: TargetFieldsProps & {
  value: AudienceValue
  onChange: (value: AudienceValue) => void
  /** What is wrong with the audience as a whole. */
  error?: string
}) {
  const { kind, includeFormer, targets } = value

  return (
    <div className="flex flex-col gap-4">
      <AudienceChoice
        value={kind}
        invalid={Boolean(error) && kind === ""}
        onChange={(next) => onChange({ ...value, kind: next })}
      />
      {kind === "all" ? (
        <IncludeFormer checked={includeFormer} onChange={(next) => onChange({ ...value, includeFormer: next })} />
      ) : null}
      <AnimatePresence initial={false}>
        {kind === "targets" ? (
          <TargetList
            key="targets"
            {...targetProps}
            targets={targets}
            onChange={(next) => onChange({ ...value, targets: next })}
          />
        ) : null}
      </AnimatePresence>
      <FieldError>{error}</FieldError>
    </div>
  )
}

function AudienceChoice({
  value,
  invalid,
  onChange
}: {
  value: AudienceValue["kind"]
  invalid: boolean
  onChange: (value: AudienceValue["kind"]) => void
}) {
  const t = useTranslations("Audience")
  const id = useId()
  const choices = [
    { value: "all", label: t("allCsk") },
    { value: "targets", label: t("selectedTargets") }
  ]

  return (
    <FieldSet data-invalid={invalid}>
      <FieldLegend variant="label">{t("label")}</FieldLegend>
      <RadioGroup value={value} onValueChange={(next) => onChange(next as AudienceValue["kind"])}>
        {choices.map((choice) => (
          <Field key={choice.value} orientation="horizontal" data-invalid={invalid}>
            <RadioGroupItem id={`${id}-${choice.value}`} value={choice.value} aria-invalid={invalid || undefined} />
            <FieldLabel htmlFor={`${id}-${choice.value}`} className="font-normal">
              {choice.label}
            </FieldLabel>
          </Field>
        ))}
      </RadioGroup>
    </FieldSet>
  )
}

function IncludeFormer({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const t = useTranslations("Audience")
  const id = useId()
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={checked} onCheckedChange={onChange} />
      <FieldLabel htmlFor={id} className="font-normal">
        {t("includeFormer")}
      </FieldLabel>
    </Field>
  )
}

import type { MembershipSelection } from "@csk-hub/shared/shared/visibility"
import { useId } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { RadioGroup, RadioGroupItem } from "@/shared/ui/base/radio-group"
import { AnimatePresence } from "motion/react"
import { MembershipFields } from "./Membership"
import { type AudienceTarget, type TargetFieldsProps, TargetList } from "./TargetList"

export type { AudienceTarget }

export type AudienceValue = {
  /** Blank until someone chooses, for an editor that must not suggest everyone. */
  kind: "all" | "targets" | ""
  /** Kept while everyone is chosen, so that changing back loses nothing. */
  targets: AudienceTarget[]
  membership: MembershipSelection
}

/**
 * Who a Post or an Event is for: everyone in CSK, or chosen Groups and Voices, and the membership statuses among them.
 * The rows keep their own keys, so remount it with a new `key` when the Targets change from outside.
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
  const { kind, targets, membership } = value
  return (
    <div className="flex flex-col gap-4">
      <AudienceChoice
        value={kind}
        invalid={Boolean(error) && kind === ""}
        onChange={(next) => onChange({ ...value, kind: next })}
      />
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
      <MembershipFields
        required
        value={membership}
        onChange={(change) => onChange({ ...value, membership: { ...membership, ...change } })}
      />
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
  return (
    <Choices
      legend={t("label")}
      choices={[
        { value: "all", label: t("allCsk") },
        { value: "targets", label: t("selectedTargets") }
      ]}
      value={value}
      invalid={invalid}
      onChange={(next) => onChange(next as AudienceValue["kind"])}
    />
  )
}

function Choices({
  legend,
  choices,
  value,
  invalid = false,
  onChange
}: {
  legend: string
  choices: { value: string; label: string }[]
  value: string
  invalid?: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <FieldSet data-invalid={invalid}>
      <FieldLegend variant="label">{legend}</FieldLegend>
      <RadioGroup value={value} onValueChange={(next) => onChange(String(next))}>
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

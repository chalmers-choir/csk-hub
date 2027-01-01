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
  /** With chosen Targets, whether everyone in CSK may see it all the same. */
  visibleToAll: boolean
  /** Only counts when everyone may see it, which otherwise leaves out Former members. */
  includeFormer: boolean
  aimAtActive: boolean
  /** Kept while everyone is chosen, so that changing back loses nothing. */
  targets: AudienceTarget[]
}

/**
 * Who a Post or an Event is for: everyone in CSK, or chosen Groups and Voices, and whether others may see it too.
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
  const t = useTranslations("Audience")
  const activeId = useId()
  const { kind, visibleToAll, includeFormer, targets } = value
  const isOpenToAll = kind === "all" || (kind === "targets" && visibleToAll)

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
      {kind === "targets" ? (
        <VisibilityChoice visibleToAll={visibleToAll} onChange={(next) => onChange({ ...value, visibleToAll: next })} />
      ) : null}
      {isOpenToAll ? (
        <IncludeFormer checked={includeFormer} onChange={(next) => onChange({ ...value, includeFormer: next })} />
      ) : null}
      {kind !== "" ? (
        <div className="flex flex-col gap-1">
          <Field orientation="horizontal">
            <Checkbox
              id={activeId}
              checked={value.aimAtActive}
              aria-describedby={`${activeId}-help`}
              onCheckedChange={(aimAtActive) => onChange({ ...value, aimAtActive })}
            />
            <FieldLabel htmlFor={activeId} className="font-normal">
              {t("aimAtActive")}
            </FieldLabel>
          </Field>
          <p id={`${activeId}-help`} className="pl-6 text-xs text-muted-foreground">
            {t("aimHelp")}
          </p>
        </div>
      ) : null}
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

/** Who may see what is meant for the chosen Targets. */
function VisibilityChoice({
  visibleToAll,
  onChange
}: {
  visibleToAll: boolean
  onChange: (visibleToAll: boolean) => void
}) {
  const t = useTranslations("Audience")
  return (
    <Choices
      legend={t("visibility")}
      choices={[
        { value: "targets", label: t("visibleToTargets") },
        { value: "all", label: t("visibleToAll") }
      ]}
      value={visibleToAll ? "all" : "targets"}
      onChange={(next) => onChange(next === "all")}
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

import type { PostAudienceTarget } from "@csk-hub/api-client"
import { validationMessageIds } from "@csk-hub/shared/shared/schemas"
import { AnimatePresence } from "motion/react"
import { useId, useState } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { useValidationMessage } from "@/core/i18n/ValidationErrors"
import { SelectField } from "@/shared/forms/Fields"
import { Button } from "@/shared/ui/base/button"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { DialogClose, DialogFooter, DialogHeader, DialogTitle } from "@/shared/ui/base/dialog"
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/shared/ui/base/field"
import { RadioGroup, RadioGroupItem } from "@/shared/ui/base/radio-group"
import { AudienceTargets, type TargetRow } from "./AudienceTargets"
import { type AddressOptions, lostPublisher, type PostAddress } from "./post-address"

/** Nothing is chosen until the Member picks one, so nobody publishes to everyone by accident. */
type AudienceKind = "all" | "targets" | ""

/** Mounts each time the dialog opens, so Cancel leaves nothing behind. */
export function AddressEditor({
  initial,
  onDone,
  ...props
}: AddressOptions & { initial: PostAddress; onDone: (address: PostAddress) => void }) {
  const { options, targetErrors, audienceInvalid } = props
  const t = useTranslations("Posts")
  const common = useTranslations("Common")
  const [publisherGroupId, setPublisherGroupId] = useState(initial.publisherGroupId)
  const [audience, setAudience] = useState<AudienceKind>(initialAudience(initial))
  const [includeFormer, setIncludeFormer] = useState(initial.includeFormer)
  const [rows, setRows] = useState<TargetRow[]>(() =>
    initial.targets.map((target, index) => ({ ...target, key: String(index) }))
  )

  function changePublisher(next: string) {
    // Targets the new publisher may not address would fail on save; drop them now.
    const usable = options.audiencesByPublisher[next] ?? []
    setRows(rows.filter((row) => row.groupId === null || usable.includes(row.groupId)))
    setPublisherGroupId(next || null)
  }

  function done() {
    const targets: PostAudienceTarget[] = rows.map(({ groupId, voiceFamily }) => ({ groupId, voiceFamily }))
    onDone({
      publisherGroupId,
      audienceAll: audience === "all",
      includeFormer: audience === "all" && includeFormer,
      targets: audience === "targets" ? targets : []
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("addressTitle")}</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <Publisher {...props} publisherGroupId={publisherGroupId} onChange={changePublisher} />
        <AudienceChoice value={audience} missing={Boolean(audienceInvalid) && audience === ""} onChange={setAudience} />
        {audience === "all" ? <IncludeFormer checked={includeFormer} onChange={setIncludeFormer} /> : null}
        <AnimatePresence initial={false}>
          {audience === "targets" ? (
            <AudienceTargets
              key="targets"
              rows={rows}
              onChange={setRows}
              groups={options.groups}
              allowedGroupIds={options.audiencesByPublisher[publisherGroupId ?? ""] ?? []}
              targetErrors={targetErrors}
            />
          ) : null}
        </AnimatePresence>
      </div>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>{common("cancel")}</DialogClose>
        <Button type="button" onClick={done}>
          {t("addressDone")}
        </Button>
      </DialogFooter>
    </>
  )
}

/** Everyone in CSK leaves out those who have left, unless the Member includes them. */
function IncludeFormer({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const t = useTranslations("Posts")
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

function initialAudience({ audienceAll, targets }: PostAddress): AudienceKind {
  if (audienceAll) return "all"
  return targets.length ? "targets" : ""
}

function Publisher({
  publisherGroupId,
  onChange,
  ...props
}: AddressOptions & { publisherGroupId: string | null; onChange: (publisherGroupId: string) => void }) {
  const { options, identityFixed } = props
  const t = useTranslations("Posts")

  if (identityFixed) {
    return (
      <Field>
        <FieldLabel>{t("publisherLabel")}</FieldLabel>
        <p className="text-sm">
          {options.groups.find((group) => group.id === publisherGroupId)?.name ?? t("personalPublisher")}
        </p>
      </Field>
    )
  }

  const lost = lostPublisher(publisherGroupId, props)
  return (
    <SelectField
      label={t("publisherLabel")}
      value={publisherGroupId ?? ""}
      invalid={Boolean(lost)}
      error={lost ? t("publisherNoLongerAvailable", { name: lost.name }) : undefined}
      options={[
        { value: "", label: t("personalPublisher") },
        ...options.publishers.map((group) => ({ value: group.id, label: group.name })),
        ...(lost ? [{ value: lost.id, label: lost.name }] : [])
      ]}
      onValueChange={onChange}
    />
  )
}

function AudienceChoice({
  value,
  missing,
  onChange
}: {
  value: AudienceKind
  missing: boolean
  onChange: (value: AudienceKind) => void
}) {
  const t = useTranslations("Posts")
  const formatValidation = useValidationMessage()
  const id = useId()
  const choices = [
    { value: "all", label: t("allCsk") },
    { value: "targets", label: t("selectedTargets") }
  ]

  return (
    <FieldSet data-invalid={missing}>
      <FieldLegend variant="label">{t("audienceLabel")}</FieldLegend>
      <RadioGroup value={value} onValueChange={(next) => onChange(next as AudienceKind)}>
        {choices.map((choice) => (
          <Field key={choice.value} orientation="horizontal" data-invalid={missing}>
            <RadioGroupItem id={`${id}-${choice.value}`} value={choice.value} aria-invalid={missing || undefined} />
            <FieldLabel htmlFor={`${id}-${choice.value}`} className="font-normal">
              {choice.label}
            </FieldLabel>
          </Field>
        ))}
      </RadioGroup>
      <FieldError>
        {missing ? formatValidation({ message: validationMessageIds.audienceRequired }) : undefined}
      </FieldError>
    </FieldSet>
  )
}

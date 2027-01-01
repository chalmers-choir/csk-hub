import { VOICE_DIVISIONS } from "@csk-hub/shared/features/voice/model"
import { useId } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { cn } from "@/shared/utils"
import { type ChecklistKind, kindOfGroup } from "./audience-kind"
import { type AudienceGroup, type AudienceTarget, NO_TARGET } from "./audience-target"

type Choice = { target: AudienceTarget; label: string; disabled?: boolean }

/** One checkbox for each whole Group of the kind, or for each Voice capability. */
export function TargetChecklist({
  kind,
  targets,
  groups,
  onChange
}: {
  kind: ChecklistKind
  targets: AudienceTarget[]
  groups: readonly AudienceGroup[]
  onChange: (targets: AudienceTarget[]) => void
}) {
  const t = useTranslations("Audience")
  const id = useId()
  const isChosen = (target: AudienceTarget) => targets.some((row) => isSame(row, target))
  const choices = choicesFor(kind, groups, isChosen)
  const hasLongNames = kind === "gigGroups" || kind === "committees"

  return (
    <fieldset>
      <legend className="sr-only">{t(`kinds.${kind}`)}</legend>
      <div className={cn("grid gap-x-5 gap-y-3", hasLongNames ? "sm:grid-cols-2" : "grid-cols-2 sm:grid-cols-4")}>
        {choices.map(({ target, label, disabled }, index) => (
          <label
            key={target.groupId ?? target.voiceCapability}
            className="flex items-center gap-2 text-sm has-disabled:text-muted-foreground"
            htmlFor={`${id}-${index}`}
          >
            <Checkbox
              id={`${id}-${index}`}
              checked={isChosen(target)}
              disabled={disabled}
              onCheckedChange={(checked) =>
                onChange(checked ? [...targets, target] : targets.filter((row) => !isSame(row, target)))
              }
            />
            {label}
          </label>
        ))}
      </div>
      {choices.length === 0 ? <p className="text-sm text-muted-foreground">{t("nothingToChoose")}</p> : null}
      {choices.some(({ disabled }) => disabled) ? (
        <p className="mt-2 text-xs text-muted-foreground">{t("someChoirsUnavailable")}</p>
      ) : null}
    </fieldset>
  )
}

/** Every Choir is listed, but only the other Groups one may choose. What is already chosen can always be cleared. */
function choicesFor(
  kind: ChecklistKind,
  groups: readonly AudienceGroup[],
  isChosen: (target: AudienceTarget) => boolean
): Choice[] {
  if (kind === "capabilities") {
    return VOICE_DIVISIONS.map((voice) => ({ target: { ...NO_TARGET, voiceCapability: voice }, label: voice }))
  }
  return groups
    .filter((group) => kindOfGroup(group) === kind)
    .map(({ value, label, unavailableLabel }) => {
      const target = { ...NO_TARGET, groupId: value }
      if (unavailableLabel && isChosen(target)) return { target, label: unavailableLabel }
      return { target, label, disabled: unavailableLabel !== undefined }
    })
    .filter(({ disabled }) => kind === "choirs" || !disabled)
}

function isSame(a: AudienceTarget, b: AudienceTarget) {
  return a.groupId === b.groupId && a.voiceFamily === b.voiceFamily && a.voiceCapability === b.voiceCapability
}

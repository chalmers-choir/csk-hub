import {
  COMMITTEE_TYPES,
  GroupType,
  groupTypeKey,
  NAMED_COMMITTEE_TYPES,
  PAST_GROUP_TYPES,
  type PastGroupType
} from "@csk-hub/shared/core/org-structure"
import { AnimatePresence } from "motion/react"
import { useId } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { SelectField } from "@/shared/forms/Fields"
import { Checkbox } from "@/shared/ui/base/checkbox"
import { usePastGroupsLabel } from "../group-label"
import { kindOfGroup, targetsFor } from "./audience-kind"
import { type AudienceGroup, type AudienceTarget, NO_TARGET } from "./audience-target"
import { Unfold } from "./Unfold"

const TYPE_ORDER: readonly GroupType[] = [GroupType.Board, ...COMMITTEE_TYPES, ...NAMED_COMMITTEE_TYPES]

/** One committee that is over, or every one of its type, listed by type with the latest first. */
export function PateterSelect({
  targets,
  groups,
  pastGroupTypes,
  onChange
}: {
  targets: AudienceTarget[]
  groups: readonly AudienceGroup[]
  pastGroupTypes: readonly PastGroupType[]
  onChange: (targets: AudienceTarget[]) => void
}) {
  const t = useTranslations("Audience")
  const types = useTranslations("Groups.types")
  const posts = useTranslations("Posts.publisherGroups")
  const pastGroupsLabel = usePastGroupsLabel()
  const sittingId = useId()
  const [chosen] = targetsFor("pateter", targets, groups)
  const chosenType = chosen?.pastGroupType ?? null
  const chosenValue = chosenType ?? chosen?.groupId ?? ""

  const choicesOf = (type: GroupType) => {
    const heading = type === GroupType.Other ? posts("other") : types(groupTypeKey(type))
    const pastType = PAST_GROUP_TYPES.find((candidate) => candidate === type)
    const isOffered = pastType && (pastGroupTypes.includes(pastType) || pastType === chosenType)
    const everyPast = isOffered ? [{ value: pastType, label: pastGroupsLabel(pastType), heading }] : []
    const single = groups
      .filter((group) => group.type === type && kindOfGroup(group) === "pateter")
      .filter(({ value, unavailableLabel }) => !unavailableLabel || value === chosenValue)
      .sort((a, b) => (b.pastYear ?? 0) - (a.pastYear ?? 0) || a.label.localeCompare(b.label, "sv"))
      .map(({ value, label, unavailableLabel }) => {
        // Under "Sexmästeriet" the year is enough, while the chosen one is shown in full.
        const years = label.startsWith(heading) ? label.slice(heading.length).trim() : undefined
        return {
          value,
          label: unavailableLabel ?? label,
          disabled: unavailableLabel !== undefined,
          heading,
          labelUnderHeading: unavailableLabel ? undefined : years
        }
      })
    return [...everyPast, ...single]
  }
  const choices = TYPE_ORDER.flatMap(choicesOf)

  const replaceWith = (next: AudienceTarget | null) => {
    const others = targets.filter((target) => target !== chosen)
    onChange(next ? [...others, next] : others)
  }
  const choose = (value: string) => {
    const pastGroupType = PAST_GROUP_TYPES.find((type) => type === value)
    if (pastGroupType) replaceWith({ ...NO_TARGET, pastGroupType })
    else replaceWith(value ? { ...NO_TARGET, groupId: value } : null)
  }

  if (choices.length === 0) return <p className="text-sm text-muted-foreground">{t("nothingToChoose")}</p>

  return (
    <div>
      <SelectField
        label={t("pastCommittee")}
        value={chosenValue}
        options={[{ value: "", label: t("choosePastCommittee") }, ...choices]}
        onValueChange={choose}
      />
      <AnimatePresence initial={false}>
        {chosen && chosenType ? (
          <Unfold key="sitting">
            <label className="flex items-center gap-2 text-sm" htmlFor={sittingId}>
              <Checkbox
                id={sittingId}
                checked={chosen.includesSitting}
                onCheckedChange={(includesSitting) => replaceWith({ ...chosen, includesSitting })}
              />
              {t("includeSitting")}
            </label>
          </Unfold>
        ) : null}
      </AnimatePresence>
    </div>
  )
}

import type { GroupLabel } from "@csk-hub/api-client"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import {
  formatActingGroupLabel,
  formatGroupLabel,
  type GroupLabelInput,
  groupTypeKey,
  type PastGroupType
} from "@csk-hub/shared/core/org-structure"
import { useTranslations } from "@/core/i18n/translations"

/** Names Groups in the reader's locale from the label parts the API sends, an annual one always with its year. */
export function useGroupLabel() {
  const t = useTranslations("Groups")
  // The contract spells the shared enums as their string values.
  return (label: GroupLabel | GroupLabelInput) => formatGroupLabel(label as GroupLabelInput, t)
}

/** Names Groups as publisher, organiser or audience: without the year while it is the current one. */
export function useActingGroupLabel() {
  const t = useTranslations("Groups")
  return (label: GroupLabel | GroupLabelInput) => formatActingGroupLabel(label as GroupLabelInput, stockholmToday(), t)
}

/** Names every past committee of a type, as in "Alla tidigare styren", and says when the sitting one is included. */
export function usePastGroupsLabel() {
  const t = useTranslations("Groups")
  return (type: PastGroupType, includesSitting = false) => {
    const name = t(`allPast.${groupTypeKey(type)}`)
    return includesSitting ? t("includingSitting", { name }) : name
  }
}

/** Names whom a Target picks out besides its Voice: one Group, every past committee of a type, or null for all of CSK. */
export function useTargetGroupLabel() {
  const groupLabel = useActingGroupLabel()
  const pastGroupsLabel = usePastGroupsLabel()
  return (target: { group: GroupLabel | null; pastGroupType: PastGroupType | null; includesSitting: boolean }) => {
    if (target.pastGroupType) return pastGroupsLabel(target.pastGroupType, target.includesSitting)
    return target.group ? groupLabel(target.group) : null
  }
}

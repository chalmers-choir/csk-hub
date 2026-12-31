import type { GroupLabel } from "@csk-hub/api-client"
import { stockholmToday } from "@csk-hub/shared/core/dates"
import { formatActingGroupLabel, formatGroupLabel, type GroupLabelInput } from "@csk-hub/shared/core/org-structure"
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

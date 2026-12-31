import { GroupType } from "@csk-hub/shared/core/org-structure"
import { useTranslations } from "@/core/i18n/translations"
import { useGroupLabel } from "@/features/org-structure/group-label"
import type { EventFormField } from "../errors"
import type { EventFormOptions } from "../queries"

/* What the parts of the Event form share. */

export type EventFieldsProps = {
  options: EventFormOptions
  /** What the API refused about a field, in the reader's language. */
  errorFor: (field: EventFormField) => string | undefined
}

export function invalid(error: string | undefined) {
  return { invalid: Boolean(error), error }
}

// Choirs and their Sections first, as most Targets name them, then every other group.
const GROUP_TYPE_ORDER: Partial<Record<string, number>> = { [GroupType.Choir]: 0, [GroupType.Section]: 1 }

/** The form's groups named in the reader's locale, in the order the pickers offer them. */
export function useNamedGroups(groups: EventFormOptions["groups"]) {
  const groupLabel = useGroupLabel()
  return groups
    .map((group) => ({ id: group.id, active: group.active, type: group.label.type, name: groupLabel(group.label) }))
    .sort(
      (a, b) => (GROUP_TYPE_ORDER[a.type] ?? 2) - (GROUP_TYPE_ORDER[b.type] ?? 2) || a.name.localeCompare(b.name, "sv")
    )
}

/** Archived Groups and locations stay selectable where an Event already has them, and say so. */
export function useOptionName() {
  const t = useTranslations("Events.form")
  return ({ name, active }: { name: string; active: boolean }) => (active ? name : t("archivedOption", { name }))
}

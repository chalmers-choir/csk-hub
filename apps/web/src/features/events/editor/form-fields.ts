import { GroupType, isInOrganisationYear, isPastCommittee } from "@csk-hub/shared/core/org-structure"
import { EVENT_TYPES, type EventType } from "@csk-hub/shared/features/events/model"
import { useTranslations } from "@/core/i18n/translations"
import { useActingGroupLabel } from "@/features/org-structure/group-label"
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
  const groupLabel = useActingGroupLabel()
  return groups
    .map((group) => ({
      id: group.id,
      active: group.active,
      type: group.label.type,
      organisationYear: group.label.organisationYear,
      archivedOn: group.label.archivedOn,
      name: groupLabel(group.label)
    }))
    .sort(
      (a, b) => (GROUP_TYPE_ORDER[a.type] ?? 2) - (GROUP_TYPE_ORDER[b.type] ?? 2) || a.name.localeCompare(b.name, "sv")
    )
}

/**
 * The Groups offered as the organiser of an Event of this type. A Choir's Konsertmästare organises Concerts for the
 * Choir and nothing else.
 */
export function organiserIds(options: EventFormOptions, type: EventType) {
  if (type !== "Concert") return options.organiserGroupIds
  return [...options.organiserGroupIds, ...options.concertOrganiserGroupIds]
}

/** The types that the chosen organiser may have. */
export function typesFor(options: EventFormOptions, organiserGroupId: string): readonly EventType[] {
  return options.concertOrganiserGroupIds.includes(organiserGroupId) ? ["Concert"] : EVENT_TYPES
}

/**
 * The Groups an Event on this day can be for: a committee has no members before its year, and pateter once it is over. A
 * Group that is already chosen stays, so that changing the date never clears it unseen.
 */
export function targetableGroups(groups: EventFormOptions["groups"], eventDay: string, chosenIds: readonly string[]) {
  return groups.filter(
    ({ id, label }) =>
      chosenIds.includes(id) ||
      isInOrganisationYear(label.organisationYear, eventDay) ||
      isPastCommittee(label, eventDay)
  )
}

/** Archived Groups and locations stay selectable where an Event already has them, and say so. */
export function useOptionName() {
  const t = useTranslations("Events.form")
  return ({ name, active }: { name: string; active: boolean }) => (active ? name : t("archivedOption", { name }))
}

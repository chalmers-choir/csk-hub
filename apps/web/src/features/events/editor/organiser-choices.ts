import { useGroupedChoices } from "@/features/org-structure/audience-editor"
import type { OfficialEventType } from "@csk-hub/shared/features/events/model"
import { useTranslations } from "@/core/i18n/translations"
import { useActingGroupLabel } from "@/features/org-structure/group-label"
import type { EventFormOptions } from "../queries"
import { organiserIds } from "./form-fields"

/** Who a new Event can be organised by. Official types belong to a Group. */
export function useOrganiserChoices() {
  const t = useTranslations("Events")
  const groupLabel = useActingGroupLabel()
  const grouped = useGroupedChoices()
  return (options: EventFormOptions, officialType: OfficialEventType | null) => [
    ...(officialType ? [] : [{ id: "personal", name: t("form.myself"), heading: undefined }]),
    ...grouped(
      options.groups
        .filter(({ id }) => organiserIds(options, officialType).includes(id))
        .map(({ id, label }) => ({ id, type: label.type, name: groupLabel(label) }))
        .sort((a, b) => a.name.localeCompare(b.name))
    )
  ]
}

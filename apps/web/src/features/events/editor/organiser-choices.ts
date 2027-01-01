import { useGroupedChoices } from "@/features/org-structure/audience-editor"
import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { useActingGroupLabel } from "@/features/org-structure/group-label"
import type { EventFormOptions } from "../queries"

export function useOrganiserChoices() {
  const t = useTranslations("Events")
  const groupLabel = useActingGroupLabel()
  const grouped = useGroupedChoices()
  const session = useSession()
  return (options: EventFormOptions) => [
    ...(hasAdminRole(session?.user.role) ? [{ id: "unassigned", name: t("form.noOrganiserGroup") }] : []),
    ...grouped(
      options.groups
        .filter(({ id }) => options.organiserGroupIds.includes(id) || options.concertOrganiserGroupIds.includes(id))
        .map(({ id, label }) => {
          const name = groupLabel(label)
          return {
            id,
            type: label.type,
            name: options.concertOrganiserGroupIds.includes(id) ? t("newPage.concertsOnly", { name }) : name
          }
        })
        .sort((a, b) => a.name.localeCompare(b.name))
    )
  ]
}

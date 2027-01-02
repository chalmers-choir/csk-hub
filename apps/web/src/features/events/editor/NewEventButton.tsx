import type { OfficialEventType } from "@csk-hub/shared/features/events/model"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { CreateAsButton } from "@/shared/ui/CreateAsDialog"
import { newEventLink } from "../editor-links"
import { eventFormOptionsQuery } from "../queries"
import { useOrganiserChoices } from "./organiser-choices"

export function NewEventButton({ adminType = null }: { adminType?: OfficialEventType | null }) {
  const t = useTranslations("Events")
  const errors = useTranslations("Errors")
  const router = useRouter()
  const queryClient = useQueryClient()
  useQuery(eventFormOptionsQuery)
  const organiserChoices = useOrganiserChoices()

  useEffect(() => {
    void router.preloadRoute(newEventLink(adminType)).catch(() => {})
  }, [router, adminType])

  return (
    <CreateAsButton
      label={t("list.new")}
      title={t("newPage.organiseAs")}
      description={t("newPage.organiseAsDescription")}
      empty={t("newPage.noOrganisers")}
      loadError={{ title: errors("failedTitle"), description: errors("failedDescription") }}
      loadChoices={async () =>
        organiserChoices(await queryClient.query({ ...eventFormOptionsQuery, staleTime: "static" }), adminType)
      }
      onChoose={(organiser) => void router.navigate(newEventLink(adminType, organiser))}
    />
  )
}

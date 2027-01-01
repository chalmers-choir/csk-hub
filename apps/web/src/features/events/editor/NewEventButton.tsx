import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { CreateAsButton } from "@/shared/ui/CreateAsDialog"
import { eventFormOptionsQuery } from "../queries"
import { useOrganiserChoices } from "./organiser-choices"

export function NewEventButton() {
  const t = useTranslations("Events")
  const errors = useTranslations("Errors")
  const router = useRouter()
  const queryClient = useQueryClient()
  useQuery(eventFormOptionsQuery)
  const organiserChoices = useOrganiserChoices()

  useEffect(() => {
    void router.preloadRoute({ to: "/events/manage/new", search: {} }).catch(() => {})
  }, [router])

  return (
    <CreateAsButton
      label={t("list.new")}
      title={t("newPage.organiseAs")}
      description={t("newPage.organiseAsDescription")}
      empty={t("newPage.noOrganisers")}
      loadError={{ title: errors("failedTitle"), description: errors("failedDescription") }}
      loadChoices={async () =>
        organiserChoices(await queryClient.query({ ...eventFormOptionsQuery, staleTime: "static" }))
      }
      onChoose={(organiser) => void router.navigate({ to: "/events/manage/new", search: { organiser } })}
    />
  )
}

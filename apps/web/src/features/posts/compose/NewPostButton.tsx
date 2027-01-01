import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useRouter } from "@tanstack/react-router"
import { useEffect } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { CreateAsButton } from "@/shared/ui/CreateAsDialog"
import { composeOptionsQuery } from "../queries"
import { useComposeOptions, usePublisherChoices } from "./post-address"

export function NewPostButton() {
  const t = useTranslations("Posts")
  const errors = useTranslations("Errors")
  const router = useRouter()
  const queryClient = useQueryClient()
  useQuery(composeOptionsQuery)
  const composeOptions = useComposeOptions()
  const publisherChoices = usePublisherChoices()

  useEffect(() => {
    void router.preloadRoute({ to: "/news/new", search: {} }).catch(() => {})
  }, [router])

  return (
    <CreateAsButton
      label={t("writePost")}
      title={t("publisherLabel")}
      description={t("choosePublisher")}
      hideDescription
      loadError={{ title: errors("failedTitle"), description: errors("failedDescription") }}
      loadChoices={async () =>
        publisherChoices(composeOptions(await queryClient.query({ ...composeOptionsQuery, staleTime: "static" })))
      }
      onChoose={(publisher) => void router.navigate({ to: "/news/new", search: { publisher } })}
    />
  )
}

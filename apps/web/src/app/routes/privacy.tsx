import { createFileRoute } from "@tanstack/react-router"
import { z } from "zod"
import { InformationLayout } from "@/app/InformationLayout"
import { PrivacyPage } from "@/app/screens/PrivacyPage"
import { pageTitle } from "@/core/navigation/page-title"
import { searchParam } from "@/core/navigation/search"

export const Route = createFileRoute("/privacy")({
  staticData: { shell: "optional" },
  validateSearch: z.object({ view: searchParam(z.literal("technical")) }),
  head: ({ match }) =>
    pageTitle(
      match,
      match.context.t(match.search.view === "technical" ? "Public.privacy.technical.title" : "Public.info.privacyTitle")
    ),
  component: PrivacyRoute
})

function PrivacyRoute() {
  return (
    <InformationLayout>
      <PrivacyPage technical={Route.useSearch().view === "technical"} />
    </InformationLayout>
  )
}

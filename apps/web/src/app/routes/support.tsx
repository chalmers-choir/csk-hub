import { createFileRoute } from "@tanstack/react-router"
import { PublicPage } from "@/app/PublicPage"
import { SupportPage } from "@/app/screens/SupportPage"
import { pageTitle } from "@/core/navigation/page-title"

export const Route = createFileRoute("/support")({
  head: ({ match }) => pageTitle(match, match.context.t("Public.info.supportTitle")),
  component: SupportRoute
})

function SupportRoute() {
  return (
    <PublicPage wide>
      <SupportPage />
    </PublicPage>
  )
}

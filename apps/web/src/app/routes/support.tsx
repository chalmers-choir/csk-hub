import { createFileRoute } from "@tanstack/react-router"
import { InformationLayout } from "@/app/InformationLayout"
import { SupportPage } from "@/app/screens/SupportPage"
import { pageTitle } from "@/core/navigation/page-title"

export const Route = createFileRoute("/support")({
  staticData: { shell: "optional" },
  head: ({ match }) => pageTitle(match, match.context.t("Public.info.supportTitle")),
  component: SupportRoute
})

function SupportRoute() {
  return (
    <InformationLayout>
      <SupportPage />
    </InformationLayout>
  )
}

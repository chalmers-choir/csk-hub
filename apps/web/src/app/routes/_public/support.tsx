import { createFileRoute } from "@tanstack/react-router"
import { SupportPage } from "@/app/screens/SupportPage"
import { pageTitle } from "@/core/navigation/page-title"

export const Route = createFileRoute("/_public/support")({
  head: ({ match }) => pageTitle(match, match.context.t("Public.info.supportTitle")),
  component: SupportPage
})

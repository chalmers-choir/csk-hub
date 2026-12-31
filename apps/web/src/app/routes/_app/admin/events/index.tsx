import { createFileRoute } from "@tanstack/react-router"
import { pageTitle } from "@/core/navigation/page-title"
import { EventSettingsScreen } from "@/features/events"

export const Route = createFileRoute("/_app/admin/events/")({
  head: ({ match }) => pageTitle(match, match.context.t("Events.settings.title")),
  component: EventSettingsScreen
})

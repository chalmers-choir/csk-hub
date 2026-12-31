import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { AbsenceReasonsScreen, AbsenceReasonsScreenSkeleton } from "@/features/events"
import { absenceReasonsQuery } from "@/features/events/queries"

export const Route = createFileRoute("/_app/admin/events/absence-reasons")({
  staticData: { crumbLayout: "editor", crumb: "adminAbsenceReasons" },
  loader: ({ context, location }) => load(context, location, absenceReasonsQuery),
  head: ({ match }) => pageTitle(match, match.context.t("Events.absenceReasons.title")),
  pendingComponent: AbsenceReasonsScreenSkeleton,
  component: AbsenceReasonsScreen
})

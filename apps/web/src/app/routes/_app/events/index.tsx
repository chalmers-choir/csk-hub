import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { UpcomingEventsScreen, UpcomingEventsScreenSkeleton } from "@/features/events"
import { memberEventsQuery, upcomingEventsSearch } from "@/features/events/queries"

export const Route = createFileRoute("/_app/events/")({
  validateSearch: upcomingEventsSearch,
  loaderDeps: ({ search }) => ({ type: search.type }),
  loader: ({ context, location, deps }) =>
    load(context, location, memberEventsQuery("upcoming", deps.type), memberEventsQuery("recent", deps.type)),
  head: ({ match }) => pageTitle(match, match.context.t("Navigation.routes.events")),
  pendingComponent: UpcomingEventsScreenSkeleton,
  component: UpcomingEventsRoute
})

function UpcomingEventsRoute() {
  // An unknown type in the address is ignored, as in the management list's filters.
  const { type, when } = Route.useSearch()
  return <UpcomingEventsScreen type={type} when={when ?? "upcoming"} />
}

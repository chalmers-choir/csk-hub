import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { UpcomingEventsScreen, UpcomingEventsScreenSkeleton } from "@/features/events"
import { memberEventsQuery, upcomingEventsSearch } from "@/features/events/queries"

export const Route = createFileRoute("/_app/admin/all-events")({
  staticData: { crumbLayout: "reading", crumb: "adminAllEvents" },
  validateSearch: upcomingEventsSearch,
  loaderDeps: ({ search }) => ({ type: search.type }),
  loader: ({ context, location, deps }) =>
    load(
      context,
      location,
      memberEventsQuery("upcoming", deps.type, "all"),
      memberEventsQuery("recent", deps.type, "all")
    ),
  head: ({ match }) => pageTitle(match, match.context.t("Navigation.routes.adminAllEvents")),
  pendingComponent: () => <UpcomingEventsScreenSkeleton scope="all" />,
  component: AllEventsRoute
})

function AllEventsRoute() {
  const { type, when } = Route.useSearch()
  return <UpcomingEventsScreen type={type} when={when ?? "upcoming"} scope="all" />
}

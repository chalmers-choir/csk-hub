import { createFileRoute, redirect } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { OFFICIAL_EVENT_PAGES } from "@/core/navigation/official-event-pages"
import { pageTitle } from "@/core/navigation/page-title"
import { EventsScreen, EventsScreenSkeleton } from "@/features/events"
import { managedEventsQuery, officialEventFilters, officialEventSearch } from "@/features/events/queries"

export const Route = createFileRoute("/_app/admin/official-events/$page/")({
  staticData: { crumbLayout: "readingTight" },
  validateSearch: officialEventSearch,
  beforeLoad: ({ context }) => {
    // Rehearsals have a page of their own, with the Series.
    if (context.adminType === "Rehearsal") throw redirect({ to: "/admin/rehearsals", replace: true })
  },
  loaderDeps: ({ search }) => ({ status: search.status }),
  loader: ({ context, location, deps }) => {
    const filters = officialEventFilters(context.adminType, deps)
    return load(context, location, managedEventsQuery(filters), managedEventsQuery({ ...filters, when: "past" }))
  },
  head: ({ match }) =>
    pageTitle(match, match.context.t(`Navigation.routes.${OFFICIAL_EVENT_PAGES[match.context.adminType].label}`)),
  pendingComponent: OfficialEventsPending,
  component: OfficialEventsRoute
})

function OfficialEventsRoute() {
  const { adminType } = Route.useRouteContext()
  return <EventsScreen filters={officialEventFilters(adminType, Route.useSearch())} adminType={adminType} />
}

function OfficialEventsPending() {
  const { adminType } = Route.useRouteContext()
  return <EventsScreenSkeleton adminType={adminType} />
}

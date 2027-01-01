import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { EventsScreen, EventsScreenSkeleton } from "@/features/events"
import { eventListFilters, eventListSearch, managedEventsQuery } from "@/features/events/queries"

/** The Events the caller organises; the API answers with only those. */
export const Route = createFileRoute("/_app/events/manage/")({
  staticData: { crumbLayout: "readingTight" },
  validateSearch: eventListSearch,
  loaderDeps: ({ search }) => ({ filters: eventListFilters({ ...search, when: undefined }) }),
  loader: ({ context, location, deps: { filters } }) =>
    load(context, location, managedEventsQuery(filters), managedEventsQuery({ ...filters, when: "past" })),
  head: ({ match }) => pageTitle(match, match.context.t("Events.list.mine")),
  pendingComponent: EventsScreenSkeleton,
  component: EventsRoute
})

function EventsRoute() {
  return <EventsScreen filters={eventListFilters(Route.useSearch())} />
}

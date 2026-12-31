import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { RehearsalScheduleScreen, RehearsalScheduleScreenSkeleton } from "@/features/events"
import { rehearsalScheduleQuery, scheduleFilters, scheduleSearch } from "@/features/events/queries"

export const Route = createFileRoute("/_app/events/manage/rehearsals")({
  staticData: { crumbParents: [{ label: "events", to: "/events" }], crumb: "eventsRehearsals" },
  validateSearch: scheduleSearch,
  loaderDeps: ({ search }) => ({ filters: scheduleFilters(search) }),
  loader: ({ context, location, deps: { filters } }) => load(context, location, rehearsalScheduleQuery(filters)),
  head: ({ match }) => pageTitle(match, match.context.t("Events.schedule.title")),
  pendingComponent: RehearsalScheduleScreenSkeleton,
  component: RehearsalScheduleRoute
})

function RehearsalScheduleRoute() {
  return <RehearsalScheduleScreen filters={scheduleFilters(Route.useSearch())} />
}

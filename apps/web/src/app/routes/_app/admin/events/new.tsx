import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { NewEventScreen, NewEventScreenSkeleton } from "@/features/events"
import { eventFormOptionsQuery, newEventSearch } from "@/features/events/queries"

export const Route = createFileRoute("/_app/admin/events/new")({
  // The Event pages are shared with Manage Events, and so is their breadcrumb.
  staticData: {
    crumbLayout: "editor",
    crumbParents: [
      { label: "events", to: "/events" },
      { label: "eventsManage", to: "/events/manage" }
    ],
    crumb: "eventsNew"
  },
  validateSearch: newEventSearch,
  loader: ({ context, location }) => load(context, location, eventFormOptionsQuery),
  head: ({ match }) => pageTitle(match, match.context.t("Events.newPage.title")),
  pendingComponent: NewEventScreenSkeleton,
  component: NewEventRoute
})

function NewEventRoute() {
  return <NewEventScreen organiser={Route.useSearch().organiser} />
}

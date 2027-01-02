import { createFileRoute } from "@tanstack/react-router"
import { loadEventEditor } from "@/app/event-editor"
import { parseUuid } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { EventScreen, EventScreenSkeleton } from "@/features/events"

export const Route = createFileRoute("/_app/admin/events/$eventId")({
  // The Event pages are shared with Manage Events, and so is their breadcrumb.
  staticData: {
    crumbLayout: "editor",
    namedCrumb: true,
    crumbParents: [
      { label: "events", to: "/events" },
      { label: "eventsManage", to: "/events/manage" }
    ]
  },
  params: { parse: ({ eventId }) => ({ eventId: parseUuid(eventId) }) },
  loader: ({ context, location, params }) =>
    loadEventEditor(context, location, { eventId: params.eventId, adminType: null }),
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: EventScreenSkeleton,
  component: EventEditorRoute
})

function EventEditorRoute() {
  const { eventId } = Route.useParams()
  return <EventScreen eventId={eventId} />
}

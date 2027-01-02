import { createFileRoute } from "@tanstack/react-router"
import { loadEventEditor } from "@/app/event-editor"
import { parseUuid } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { EventScreen, EventScreenSkeleton } from "@/features/events"

export const Route = createFileRoute("/_app/events/manage/$eventId")({
  staticData: { crumbLayout: "editor", namedCrumb: true },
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

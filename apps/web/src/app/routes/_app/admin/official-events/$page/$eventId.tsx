import { createFileRoute } from "@tanstack/react-router"
import { loadEventEditor } from "@/app/event-editor"
import { parseUuid } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { EventScreen, EventScreenSkeleton } from "@/features/events"

export const Route = createFileRoute("/_app/admin/official-events/$page/$eventId")({
  staticData: { crumbLayout: "editor", namedCrumb: true },
  params: { parse: ({ eventId }) => ({ eventId: parseUuid(eventId) }) },
  loader: ({ context, location, params }) =>
    loadEventEditor(context, location, { eventId: params.eventId, adminType: context.adminType }),
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: EventScreenSkeleton,
  component: OfficialEventEditorRoute
})

function OfficialEventEditorRoute() {
  const { adminType } = Route.useRouteContext()
  return <EventScreen eventId={Route.useParams().eventId} adminType={adminType} />
}

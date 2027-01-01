import { createFileRoute } from "@tanstack/react-router"
import { load, parseUuid } from "@/app/pages"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { pageTitle } from "@/core/navigation/page-title"
import { EventScreen, EventScreenSkeleton } from "@/features/events"
import { eventEditorQuery } from "@/features/events/queries"

export const Route = createFileRoute("/_app/events/manage/$eventId")({
  staticData: { crumbLayout: "editor", namedCrumb: true },
  params: { parse: ({ eventId }) => ({ eventId: parseUuid(eventId) }) },
  loader: async ({ context, location, params }) => {
    const query = eventEditorQuery(params.eventId)
    await load(context, location, query)
    return namedPage(context.queryClient, query.queryKey, (editor) => editor.title)
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: EventScreenSkeleton,
  component: EventEditorRoute
})

function EventEditorRoute() {
  const { eventId } = Route.useParams()
  return <EventScreen eventId={eventId} />
}

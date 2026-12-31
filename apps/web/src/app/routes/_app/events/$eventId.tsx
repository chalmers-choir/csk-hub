import { createFileRoute } from "@tanstack/react-router"
import { load, parseUuid } from "@/app/pages"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { pageTitle } from "@/core/navigation/page-title"
import { EventPageScreen, EventPageScreenSkeleton } from "@/features/events"
import { eventPageQuery } from "@/features/events/queries"

export const Route = createFileRoute("/_app/events/$eventId")({
  staticData: { crumbLayout: "reading", namedCrumb: true },
  params: { parse: ({ eventId }) => ({ eventId: parseUuid(eventId) }) },
  loader: async ({ context, location, params }) => {
    const query = eventPageQuery(params.eventId)
    await load(context, location, query)
    return namedPage(context.queryClient, query.queryKey, (page) => page.title)
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: EventPageScreenSkeleton,
  component: EventRoute
})

function EventRoute() {
  const { eventId } = Route.useParams()
  return <EventPageScreen eventId={eventId} />
}

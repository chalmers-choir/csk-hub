import { createFileRoute } from "@tanstack/react-router"
import { Suspense } from "react"
import { PagePending } from "@/app/PagePending"
import { load, parseUuid, startLoading } from "@/app/pages"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { pageTitle } from "@/core/navigation/page-title"
import { EventPageScreen, EventPageScreenSkeleton } from "@/features/events"
import { eventFromCalendar, eventPageQuery } from "@/features/events/queries"

export const Route = createFileRoute("/_app/events/$eventId/")({
  staticData: { crumbLayout: "reading", namedCrumb: true },
  params: { parse: ({ eventId }) => ({ eventId: parseUuid(eventId) }) },
  loader: async ({ context, location, params }) => {
    const query = eventPageQuery(params.eventId)
    const known = eventFromCalendar(context.queryClient, params.eventId)
    if (known) startLoading(context, query)
    else await load(context, location, query)
    return namedPage(context.queryClient, query.queryKey, (page) => page.title, known?.title)
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: EventPending,
  component: EventRoute
})

function EventPending() {
  const { eventId } = Route.useParams()
  return <EventPageScreenSkeleton eventId={eventId} />
}

function EventRoute() {
  const { eventId } = Route.useParams()
  return (
    // A boundary of its own: the router's still holds the page being left, and would keep it in the document, hidden.
    <Suspense
      fallback={
        <PagePending>
          <EventPending />
        </PagePending>
      }
    >
      <EventPageScreen eventId={eventId} />
    </Suspense>
  )
}

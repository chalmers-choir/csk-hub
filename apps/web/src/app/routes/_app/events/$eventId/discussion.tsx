import { createFileRoute } from "@tanstack/react-router"
import { Suspense } from "react"
import { PagePending } from "@/app/PagePending"
import { load, parseUuid } from "@/app/pages"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { pageTitle } from "@/core/navigation/page-title"
import { EventDiscussionScreen } from "@/features/events"
import { eventFromCalendar, eventPageQuery } from "@/features/events/queries"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { Skeleton } from "@/shared/ui/base/skeleton"

export const Route = createFileRoute("/_app/events/$eventId/discussion")({
  staticData: { crumbLayout: "reading", namedCrumb: true, fullScreenDetail: true, eventDiscussion: true },
  params: { parse: ({ eventId }) => ({ eventId: parseUuid(eventId) }) },
  loader: async ({ context, location, params }) => {
    const query = eventPageQuery(params.eventId)
    // The parent Event's own permissions are verified before the dedicated discussion screen mounts.
    await load(context, location, query)
    const known = eventFromCalendar(context.queryClient, params.eventId)
    return namedPage(context.queryClient, query.queryKey, (page) => page.title, known?.title)
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: EventDiscussionPending,
  component: EventDiscussionRoute
})

function EventDiscussionPending() {
  return (
    <ContentPage busy>
      <Skeleton className="h-7 w-2/3" />
      <Skeleton className="h-16 w-full" />
    </ContentPage>
  )
}

function EventDiscussionRoute() {
  const { eventId } = Route.useParams()
  return (
    <Suspense
      fallback={
        <PagePending>
          <EventDiscussionPending />
        </PagePending>
      }
    >
      <EventDiscussionScreen eventId={eventId} />
    </Suspense>
  )
}

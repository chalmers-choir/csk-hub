import { createFileRoute } from "@tanstack/react-router"
import { load, parseUuid } from "@/app/pages"
import { namedPage } from "@/core/navigation/breadcrumbs"
import { pageTitle } from "@/core/navigation/page-title"
import { GigGroupScreen, GigGroupScreenSkeleton } from "@/features/org-structure"
import { gigGroupQuery } from "@/features/org-structure/queries"

export const Route = createFileRoute("/_app/admin/gig-groups/$groupId")({
  staticData: { namedCrumb: true },
  params: { parse: ({ groupId }) => ({ groupId: parseUuid(groupId) }) },
  loader: async ({ context, location, params }) => {
    const query = gigGroupQuery(params.groupId)
    await load(context, location, query)
    return namedPage(context.queryClient, query.queryKey, (data) => data.gigGroup.name)
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: GigGroupScreenSkeleton,
  component: GigGroupScreenRoute
})

function GigGroupScreenRoute() {
  const { groupId } = Route.useParams()
  return <GigGroupScreen groupId={groupId} />
}

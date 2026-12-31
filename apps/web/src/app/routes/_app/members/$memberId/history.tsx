import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { MemberHistoryScreen, MemberHistoryScreenSkeleton } from "@/features/member-history"
import { memberProfileQuery } from "@/features/members/queries"
import { memberHistoryQuery } from "@/features/org-structure/queries"

export const Route = createFileRoute("/_app/members/$memberId/history")({
  loader: async ({ context, location, params }) => {
    const profile = memberProfileQuery(params.memberId)
    await load(context, location, profile, memberHistoryQuery(params.memberId))
    const name = context.queryClient.getQueryData(profile.queryKey)?.profile.name
    return { title: name ? context.t("MemberProfiles.historyTitle", { name }) : undefined }
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: MemberHistoryScreenSkeleton,
  component: MemberHistoryRoute
})

function MemberHistoryRoute() {
  const { memberId } = Route.useParams()
  return <MemberHistoryScreen memberId={memberId} />
}

import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { MemberHistoryScreen, MemberHistoryScreenSkeleton } from "@/features/member-history"
import { memberProfileQuery } from "@/features/members/queries"
import { memberHistoryQuery } from "@/features/org-structure/queries"

export const Route = createFileRoute("/_app/me/history")({
  loader: async ({ context, location }) => {
    const memberId = context.session.user.id
    const profile = memberProfileQuery(memberId)
    await load(context, location, profile, memberHistoryQuery(memberId))
    const name = context.queryClient.getQueryData(profile.queryKey)?.profile.name
    return { memberId, title: name ? context.t("MemberProfiles.historyTitle", { name }) : undefined }
  },
  head: ({ match, loaderData }) => pageTitle(match, loaderData?.title),
  pendingComponent: MemberHistoryScreenSkeleton,
  component: OwnHistoryRoute
})

function OwnHistoryRoute() {
  const { memberId } = Route.useLoaderData()
  return <MemberHistoryScreen memberId={memberId} ownProfileRoute />
}

import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { NewsScreen, NewsScreenSkeleton } from "@/features/posts"
import { newsFeedQuery, newsSearch } from "@/features/posts/queries"

export const Route = createFileRoute("/_app/admin/all-posts")({
  staticData: { crumbLayout: "reading", crumb: "adminAllPosts" },
  validateSearch: newsSearch,
  loaderDeps: ({ search }) => ({ query: search.query }),
  loader: ({ context, location, deps }) => load(context, location, newsFeedQuery(deps.query ?? "", "all")),
  head: ({ match }) => pageTitle(match, match.context.t("Navigation.routes.adminAllPosts")),
  pendingComponent: () => <NewsScreenSkeleton scope="all" />,
  component: AllPostsRoute
})

function AllPostsRoute() {
  const { query } = Route.useSearch()
  return <NewsScreen query={query ?? ""} scope="all" />
}

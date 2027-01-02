import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { NewsScreen, NewsScreenSkeleton } from "@/features/posts"
import { newsFeedQuery, newsSearch, ownDraftsQuery } from "@/features/posts/queries"

export const Route = createFileRoute("/_app/news/")({
  validateSearch: newsSearch,
  loaderDeps: ({ search }) => ({ query: search.query }),
  loader: ({ context, location, deps }) => load(context, location, newsFeedQuery(deps.query ?? ""), ownDraftsQuery()),
  head: ({ match }) => pageTitle(match, match.context.t("Posts.title")),
  pendingComponent: NewsScreenSkeleton,
  component: NewsRoute
})

function NewsRoute() {
  const { query } = Route.useSearch()
  return <NewsScreen query={query ?? ""} />
}

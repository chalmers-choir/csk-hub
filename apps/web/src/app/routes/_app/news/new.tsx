import { createFileRoute } from "@tanstack/react-router"
import { load } from "@/app/pages"
import { pageTitle } from "@/core/navigation/page-title"
import { NewPostScreen, NewPostScreenSkeleton } from "@/features/posts"
import { composeOptionsQuery, newPostSearch } from "@/features/posts/queries"

export const Route = createFileRoute("/_app/news/new")({
  staticData: { crumbLayout: "reading", crumb: "newsCompose" },
  validateSearch: newPostSearch,
  loader: ({ context, location }) => load(context, location, composeOptionsQuery),
  head: ({ match }) => pageTitle(match, match.context.t("Posts.writePost")),
  pendingComponent: NewPostScreenSkeleton,
  component: NewPostRoute
})

function NewPostRoute() {
  const { publisher } = Route.useSearch()
  return <NewPostScreen publisher={publisher} />
}

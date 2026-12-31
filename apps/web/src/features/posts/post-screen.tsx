import { useSuspenseQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import { useTranslations } from "@/core/i18n/translations"
import { PageBreadcrumb } from "@/core/navigation/PageBreadcrumb"
import { RichTextContent } from "@/features/rich-text/view"
import { ContentPage } from "@/shared/layouts/content-page"
import { buttonVariants } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { toast } from "@/shared/ui/base/toast"
import { cn } from "@/shared/utils"
import { ConfirmPostCommand } from "./compose/ConfirmPostCommand"
import { unpublishPostMutation } from "./mutations"
import { PostAudience, useNamedTargets } from "./PostAudience"
import { PostByline } from "./post-byline"
import { postQuery } from "./queries"
import { PostReadMarker } from "./unread/PostReadMarker"

function PostControls({
  postId,
  revision,
  permissions
}: {
  postId: string
  revision: number
  permissions: { edit: boolean; recall: boolean }
}) {
  const t = useTranslations("Posts")
  const navigate = useNavigate()
  return (
    <div className="flex flex-wrap gap-2">
      {permissions.edit ? (
        <Link
          to="/news/$postId/edit"
          params={{ postId: postId }} // `cn` settles the base border against the outline one, as `Button` does.
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          {t("editPost")}
        </Link>
      ) : null}
      {permissions.recall ? (
        <ConfirmPostCommand
          revision={revision}
          command="unpublish"
          mutation={unpublishPostMutation(postId)}
          // Says which unpublished collection received the Post, once the Member is back on the feed.
          onDone={async ({ unpublishedTo }) => {
            await navigate({ to: "/news" })
            toast.add({
              type: "success",
              title: t("unpublishedTitle"),
              description: t(
                unpublishedTo === "group"
                  ? "unpublishedToGroup"
                  : unpublishedTo === "own"
                    ? "unpublishedToOwnDrafts"
                    : "unpublishedToAuthorDrafts"
              )
            })
          }}
        />
      ) : null}
    </div>
  )
}

export function PostScreen({ postId }: { postId: string }) {
  const { data: post } = useSuspenseQuery(postQuery(postId))
  const namedTargets = useNamedTargets()

  return (
    <ContentPage>
      <PostReadMarker postId={post.id} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Lets a long title truncate instead of pushing the controls off the row. */}
        <div className="min-w-0">
          <PageBreadcrumb current={post.title} />
        </div>
        {post.revision !== null ? (
          <PostControls postId={post.id} revision={post.revision} permissions={post.permissions} />
        ) : null}
      </div>
      <article className="flex flex-col gap-4">
        <header className="flex flex-col gap-2 border-b pb-3">
          <p className="text-xs text-muted-foreground">
            <PostByline {...post} />
          </p>
          <h1 className="font-heading text-xl font-semibold break-words">{post.title}</h1>
          <PostAudience audienceAll={post.audienceAll} targets={namedTargets(post.targets)} />
        </header>
        <RichTextContent document={post.body} className="[&.rich-text]:text-sm" />
      </article>
    </ContentPage>
  )
}

export function PostScreenSkeleton() {
  return (
    <ContentPage busy>
      <PageBreadcrumb current={<Skeleton className="h-4 w-32" />} />
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Skeleton className="size-6 rounded-full" />
          <Skeleton className="h-4 w-48" />
        </div>
        <Skeleton className="h-7 w-2/3" />
        <div className="flex flex-col gap-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
    </ContentPage>
  )
}

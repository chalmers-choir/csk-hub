import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { Link, useNavigate } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { useTranslations } from "@/core/i18n/translations"
import { DocumentReferenceGate } from "@/features/references/DocumentReferenceGate"
import { RichTextContent } from "@/features/rich-text/view"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { buttonVariants } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { toast } from "@/shared/ui/base/toast"
import { cn } from "@/shared/utils"
import { PinPostButton } from "./PinPostButton"
import { ConfirmPostCommand } from "./compose/ConfirmPostCommand"
import { unpublishPostMutation } from "./mutations"
import { PostAudience, useNamedTargets } from "./PostAudience"
import { PostByline } from "./PostByline"
import { type NewsFeedItem, postFromFeed, postQuery } from "./queries"
import { PostReadMarker } from "./unread/PostReadMarker"

function PostControls({
  postId,
  revision,
  pinned,
  permissions
}: {
  postId: string
  revision: number | null
  pinned: boolean
  permissions: { edit: boolean; recall: boolean; pin: boolean }
}) {
  const t = useTranslations("Posts")
  const navigate = useNavigate()
  return (
    <div className="flex flex-wrap gap-2">
      {permissions.pin ? <PinPostButton postId={postId} pinned={pinned} /> : null}
      {permissions.edit ? (
        <Link
          to="/news/$postId/edit"
          params={{ postId: postId }} // `cn` settles the base border against the outline one, as `Button` does.
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          {t("editPost")}
        </Link>
      ) : null}
      {permissions.recall && revision !== null ? (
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

/** A Post as the reader sees it. `controls` is left out until the reader's permissions are known. */
function PostArticle({ post, controls }: { post: Omit<NewsFeedItem, "unread">; controls?: ReactNode }) {
  const namedTargets = useNamedTargets()
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-2 border-b pb-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="min-w-0 text-xs text-muted-foreground">
            <PostByline {...post} />
          </p>
          <PostAudience {...post} targets={namedTargets(post.targets)} className="min-w-0" />
        </div>
        <h1 className="font-heading text-xl font-semibold break-words">{post.title}</h1>
      </header>
      {controls}
      <DocumentReferenceGate document={post.body}>
        <PostReadMarker postId={post.id} />
        <RichTextContent document={post.body} className="[&.rich-text]:text-sm" />
      </DocumentReferenceGate>
    </article>
  )
}

export function PostScreen({ postId }: { postId: string }) {
  const { data: post } = useSuspenseQuery(postQuery(postId))
  const canChange =
    post.permissions.pin || (post.revision !== null && (post.permissions.edit || post.permissions.recall))

  return (
    <ContentPage>
      <PostArticle
        post={post}
        controls={
          canChange ? (
            <div className="flex justify-end">
              <PostControls
                postId={post.id}
                revision={post.revision}
                pinned={Boolean(post.pinnedAt)}
                permissions={post.permissions}
              />
            </div>
          ) : null
        }
      />
    </ContentPage>
  )
}

/** Shows the Post itself when a News feed has already loaded it. */
export function PostScreenSkeleton({ postId }: { postId: string }) {
  const known = postFromFeed(useQueryClient(), postId)
  if (!known)
    return (
      <ContentPage busy>
        <PostArticleSkeleton />
      </ContentPage>
    )
  return (
    <ContentPage busy>
      {/* A cached article still marks itself read when its body is ready to display. */}
      <PostArticle post={known} />
    </ContentPage>
  )
}

function PostArticleSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Skeleton className="size-6 rounded-full" />
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-5 w-16 rounded-full" />
      </div>
      <Skeleton className="h-7 w-2/3" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    </div>
  )
}

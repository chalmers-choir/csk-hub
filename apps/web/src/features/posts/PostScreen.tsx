import { localeNames } from "@csk-hub/shared/core/i18n/locales"
import { activeContentLocale } from "@/core/i18n/locale-cookie"
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import type { ReactNode } from "react"
import { EllipsisIcon, PencilIcon, Pin, PinOff, Undo2Icon } from "lucide-react"
import { useTranslations } from "@/core/i18n/translations"
import { CommentSection } from "@/features/comments"
import { DocumentReferenceGate } from "@/features/references"
import { RichTextContent } from "@/features/rich-text/view"
import { ContentPage } from "@/shared/layouts/ContentPage"
import { Button } from "@/shared/ui/base/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from "@/shared/ui/base/dropdown-menu"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { toast } from "@/shared/ui/base/toast"
import { usePinPostCommand } from "./pin-post-command"
import { useConfirmPostCommand } from "./compose/ConfirmPostCommand"
import { unpublishPostMutation } from "./mutations"
import { PostAudience, useNamedTargets } from "./PostAudience"
import { PostByline } from "./PostByline"
import { type NewsFeedItem, postFromFeed, postQuery } from "./queries"
import { PostReadMarker } from "./unread/PostReadMarker"

const RECALLED_TO = {
  group: "unpublishedToGroup",
  own: "unpublishedToOwnDrafts",
  author: "unpublishedToAuthorDrafts"
} as const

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
  const pin = usePinPostCommand({ postId, pinned })
  const recall = useConfirmPostCommand({
    revision: revision ?? 0,
    command: "unpublish",
    mutation: unpublishPostMutation(postId),
    onDone: async ({ unpublishedTo }) => {
      await navigate({ to: "/news" })
      toast.add({
        type: "success",
        title: t("unpublishedTitle"),
        description: t(RECALLED_TO[unpublishedTo])
      })
    }
  })
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button type="button" size="icon-sm" variant="ghost" aria-label={t("postActions")} />}
        >
          <EllipsisIcon aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {permissions.pin ? (
            <DropdownMenuItem disabled={pin.pending} onClick={pin.submit}>
              {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
              {pin.label}
            </DropdownMenuItem>
          ) : null}
          {permissions.edit && revision !== null ? (
            <DropdownMenuItem onClick={() => void navigate({ to: "/news/$postId/edit", params: { postId } })}>
              <PencilIcon aria-hidden="true" />
              {t("editPost")}
            </DropdownMenuItem>
          ) : null}
          {permissions.recall && revision !== null ? (
            <DropdownMenuItem disabled={recall.pending} onClick={recall.open}>
              <Undo2Icon aria-hidden="true" />
              {recall.label}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {permissions.pin ? pin.dialog : null}
      {permissions.recall && revision !== null ? recall.dialog : null}
    </>
  )
}

/** A Post as the reader sees it. `controls` is left out until the reader's permissions are known. */
function PostArticle({ post, controls }: { post: Omit<NewsFeedItem, "unread">; controls?: ReactNode }) {
  const namedTargets = useNamedTargets()
  const t = useTranslations("Posts")
  return (
    <article className="flex flex-col gap-4">
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <PostByline
            {...post}
            detail
            audience={<PostAudience {...post} targets={namedTargets(post.targets)} className="min-w-0" />}
          />
          {controls}
        </div>
        <h1 lang={post.locale} className="font-heading text-xl font-semibold break-words">
          {post.title}
        </h1>
        {post.locale !== activeContentLocale() ? (
          <span className="text-xs text-muted-foreground">
            {t("originalFallback", { language: localeNames[post.locale] })}
          </span>
        ) : null}
      </header>
      <DocumentReferenceGate document={post.body}>
        <PostReadMarker postId={post.id} />
        <div lang={post.locale}>
          <RichTextContent document={post.body} className="[&.rich-text]:text-sm" />
        </div>
      </DocumentReferenceGate>
    </article>
  )
}

export function PostScreen({ postId }: { postId: string }) {
  const { data: post } = useSuspenseQuery(postQuery(postId))
  const canChange =
    post.permissions.pin || (post.revision !== null && (post.permissions.edit || post.permissions.recall))

  return (
    <ContentPage stickyFooter>
      <PostArticle
        post={post}
        controls={
          canChange ? (
            <PostControls
              postId={post.id}
              revision={post.revision}
              pinned={Boolean(post.pinnedAt)}
              permissions={post.permissions}
            />
          ) : null
        }
      />
      <CommentSection key={post.id} kind="posts" parentId={post.id} />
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
        <Skeleton className="size-11 rounded-full" />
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

import type { ReactionCount } from "@csk-hub/api-client"
import { useInfiniteQuery, useMutation, useMutationState, useQueryClient } from "@tanstack/react-query"
import { useContext, useRef, useState } from "react"
import { isUnauthenticated, isUnavailable } from "@/core/api-client/result"
import { sessionScope, useSession } from "@/core/auth/session"
import { useTranslations } from "@/core/i18n/translations"
import { optimisticPostReactions, ReactionBar } from "@/features/reactions"
import type { ReferenceTextFieldHandle } from "@/features/references/editor"
import { DetailFooter } from "@/shared/layouts/DetailFooter"
import { Button } from "@/shared/ui/base/button"
import { Skeleton } from "@/shared/ui/base/skeleton"
import { toast } from "@/shared/ui/base/toast"
import { CommentComposer, type DraftControl } from "./CommentComposer"
import { CommentThread } from "./CommentThread"
import { EditingComment, type OnReply, type PendingActions, type ReplyTarget } from "./discussion-context"
import {
  createCommentMutation,
  postReactionMutation,
  postReactionMutationKey,
  type PostReactionChoice
} from "./mutations"
import { dismissFailedCreate, usePendingCreates } from "./pending-comment"
import { PendingComment } from "./PendingComment"
import { discussionQuery, type Parent, useDiscussionHeadRefresh } from "./queries"

export function CommentSection(path: Parent) {
  const t = useTranslations("Discussion")
  const query = useInfiniteQuery(discussionQuery(path))
  const [reply, setReply] = useState<ReplyTarget | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const composer = useRef<ReferenceTextFieldHandle>(null)
  const draftControl = useRef<DraftControl>(null)
  const session = useSession()
  const account = sessionScope(session)
  const client = useQueryClient()
  const create = useMutation(createCommentMutation(path, account))
  const pending = usePendingCreates(path)
  const pendingActions: PendingActions = {
    retry: (input) => {
      if (!editingId) create.mutate(input)
    },
    restore: (input) => {
      if (editingId) return
      if (!draftControl.current?.restore(input.text)) {
        toast.add({ title: t("finishDraft"), type: "error" })
        return
      }
      setReply(
        input.parentCommentId && input.replyTo
          ? { rootId: input.parentCommentId, id: input.replyTo, name: input.replyName ?? null }
          : null
      )
      dismissFailedCreate(client, path, account, input.requestId)
    }
  }
  const onReply: OnReply = (target) => {
    if (editingId) return
    setReply({ rootId: target.parentCommentId ?? target.id, id: target.id, name: target.authorName })
    composer.current?.focus()
  }
  useDiscussionHeadRefresh(path, (query.data?.pages.length ?? 0) > 1)
  // The authorized parent read is already known. Keep the composer in its final position while
  // the discussion loads. If the discussion itself refuses access, never show cached content or a composer.
  if (isUnavailable(query.error) || isUnauthenticated(query.error))
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("unavailable")}
      </p>
    )
  const loading = !query.data && !query.isError
  const comments = query.data?.pages.flatMap((page) => page.items).reverse() ?? []
  const known = new Set(comments.map(({ id }) => id))
  const rootPending = pending.filter(({ input }) => !input.parentCommentId && !known.has(input.requestId))
  return (
    <EditingComment.Provider value={{ id: editingId, set: setEditingId, selfImage: session?.user.image }}>
      <section className="mt-3 flex min-w-0 flex-1 flex-col gap-4 border-t pt-4" aria-labelledby="discussion-title">
        {path.kind === "posts" && query.data ? (
          <PostReactions path={path} reactions={query.data.pages[0]?.postReactions ?? []} />
        ) : null}
        {path.kind === "posts" && loading ? <Skeleton className="h-8 w-12" /> : null}
        <h2 id="discussion-title" className="font-heading text-lg font-semibold">
          {t("title")}
        </h2>
        {!query.data && query.isError ? (
          <Button variant="outline" onClick={() => void query.refetch()}>
            {t("retry")}
          </Button>
        ) : null}
        {loading ? <CommentsSkeleton /> : null}
        {query.data && comments.length === 0 && rootPending.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : null}
        {query.hasNextPage ? (
          <Button
            variant="outline"
            disabled={query.isFetchingNextPage || editingId !== null}
            onClick={() => void query.fetchNextPage()}
          >
            {t(query.isFetchNextPageError ? "retry" : "earlier")}
          </Button>
        ) : null}
        {comments.map((comment) => (
          <CommentThread
            key={comment.id}
            path={path}
            comment={comment}
            reply={reply}
            onReply={onReply}
            pending={pending.filter(({ input }) => input.parentCommentId === comment.id)}
            pendingActions={pendingActions}
          />
        ))}
        {rootPending.map((item) => (
          <PendingComment key={item.input.requestId} path={path} item={item} actions={pendingActions} />
        ))}
      </section>
      <DetailFooter>
        <CommentComposer
          key={path.parentId}
          path={path}
          reply={reply}
          composer={composer}
          draftControl={draftControl}
          onSubmit={(input) => {
            if (editingId) return
            create.mutate(input)
            setReply(null)
            // When writing from the top of a long Post, bring the new row above the composer.
            requestAnimationFrame(() => {
              const element = document.getElementById(`pending-comment-${input.requestId}`)
              const bottom = composer.current?.getBoundingClientRect()?.top ?? window.innerHeight
              if (element && element.getBoundingClientRect().bottom > bottom)
                element.scrollIntoView({ block: "center", behavior: "instant" })
            })
          }}
          clearReply={() => setReply(null)}
        />
      </DetailFooter>
    </EditingComment.Provider>
  )
}

function CommentsSkeleton() {
  const t = useTranslations("Discussion")
  return (
    <div role="status" aria-label={t("loading")} className="flex flex-col gap-3">
      {[0, 1].map((i) => (
        <div key={i} className="flex gap-3" aria-hidden="true">
          <Skeleton className="size-11 shrink-0 rounded-full" />
          <div className="flex min-w-0 flex-1 flex-col gap-2 py-1">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

function PostReactions({ path, reactions }: { path: Parent; reactions: ReactionCount[] }) {
  const t = useTranslations("Discussion")
  const { id: editingId } = useContext(EditingComment)
  const account = sessionScope(useSession())
  const mutation = useMutation(postReactionMutation(path, account))
  const pending = useMutationState({
    filters: { mutationKey: postReactionMutationKey(path.parentId, account), status: "pending" },
    select: (mutation) => mutation.state.variables as PostReactionChoice
  })
  return (
    <div className="min-w-0">
      <ReactionBar
        reactions={optimisticPostReactions(reactions, pending)}
        disabled={!account || editingId !== null}
        onToggle={(emoji, active) => {
          if (!editingId) mutation.mutate({ emoji, active })
        }}
      />
      {mutation.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {t("error")}
        </p>
      ) : null}
    </div>
  )
}

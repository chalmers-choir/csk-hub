import type { DiscussionComment } from "@csk-hub/api-client"
import { useInfiniteQuery } from "@tanstack/react-query"
import { useContext, useState } from "react"
import { isUnauthenticated, isUnavailable } from "@/core/api-client/result"
import { useTranslations } from "@/core/i18n/translations"
import { Button } from "@/shared/ui/base/button"
import { Comment } from "./Comment"
import { EditingComment, type OnReply, type PendingActions, type ReplyTarget } from "./discussion-context"
import type { PendingCreate } from "./pending-comment"
import { PendingComment } from "./PendingComment"
import { discussionQuery, type Parent, useDiscussionHeadRefresh } from "./queries"

export function CommentThread({
  path,
  comment,
  reply,
  onReply,
  pending,
  pendingActions
}: {
  path: Parent
  comment: DiscussionComment
  reply: ReplyTarget | null
  onReply: OnReply
  pending: PendingCreate[]
  pendingActions: PendingActions
}) {
  const t = useTranslations("Discussion")
  const [expanded, setExpanded] = useState(false)
  const { id: editingId } = useContext(EditingComment)
  const activeReply = reply?.rootId === comment.id
  const showThread = expanded || activeReply || pending.length > 0
  const replyCount = comment.replyCount + pending.filter(({ status }) => status === "pending").length
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Comment
        path={path}
        comment={comment}
        onReply={(target) => {
          setExpanded(true)
          onReply(target)
        }}
      />
      {replyCount > 0 && !showThread && editingId !== comment.id ? (
        <Button
          className="ml-13 w-fit text-muted-foreground"
          size="sm"
          variant="ghost"
          type="button"
          aria-expanded={false}
          disabled={editingId !== null}
          onClick={() => {
            if (!editingId) setExpanded(true)
          }}
        >
          {t("showReplies", { count: replyCount })}
        </Button>
      ) : null}
      {showThread ? (
        <ReplyThread path={path} root={comment} onReply={onReply} pending={pending} pendingActions={pendingActions} />
      ) : null}
    </div>
  )
}

function ReplyThread({
  path,
  root,
  onReply,
  pending,
  pendingActions
}: {
  path: Parent
  root: DiscussionComment
  onReply: OnReply
  pending: PendingCreate[]
  pendingActions: PendingActions
}) {
  const t = useTranslations("Discussion")
  const { id: editingId } = useContext(EditingComment)
  const query = useInfiniteQuery(discussionQuery(path, root.id))
  useDiscussionHeadRefresh(path, (query.data?.pages.length ?? 0) > 1, root.id)
  const refused = isUnavailable(query.error) || isUnauthenticated(query.error)
  const missing = !query.data || refused
  const replies = refused ? [] : (query.data?.pages.flatMap((page) => page.items).reverse() ?? [])
  const known = new Set(replies.map(({ id }) => id))
  return (
    <div className="ml-7 flex min-w-0 flex-col gap-3 pl-3">
      {missing && query.isError ? (
        <Button
          className="self-start"
          size="sm"
          variant="outline"
          disabled={editingId !== null}
          onClick={() => void query.refetch()}
        >
          {t("retryReplies")}
        </Button>
      ) : null}
      {missing && !query.isError ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t("loadingReplies")}
        </p>
      ) : null}
      {query.hasNextPage && !refused ? (
        <Button
          className="self-start"
          size="sm"
          variant="outline"
          disabled={query.isFetchingNextPage || editingId !== null}
          onClick={() => void query.fetchNextPage()}
        >
          {t(query.isFetchNextPageError ? "retryReplies" : "earlierReplies")}
        </Button>
      ) : null}
      {replies.map((reply) => (
        <Comment key={reply.id} path={path} comment={reply} onReply={onReply} />
      ))}
      {!refused
        ? pending
            .filter(({ input }) => !known.has(input.requestId))
            .map((item) => (
              <PendingComment key={item.input.requestId} path={path} item={item} actions={pendingActions} />
            ))
        : null}
    </div>
  )
}

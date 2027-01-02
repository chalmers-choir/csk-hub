import { addComment, deleteComment, editComment, setDiscussionReaction, setPostReaction } from "@csk-hub/api-client"
import type { Reaction } from "@csk-hub/shared/shared/reactions"
import { mutationOptions, type QueryClient } from "@tanstack/react-query"
import { read } from "@/core/api-client/result"
import { createCommentKey, type CreateCommentInput } from "./pending-comment"
import { sessionQuery, sessionScope } from "@/core/auth/session"
import { command } from "@/core/api-client/command"
import { tabHeaders } from "@/core/realtime/tab"
import { refreshPostDiscussionCounts, applyPostDiscussionCounts, postQuery } from "@/features/posts/queries"
import { applySavedComment, discussionQuery, refreshDiscussionPage, type Parent } from "./queries"

type Affected = { commentId?: string; parentCommentId?: string; changesCounts?: boolean }

async function refreshAffected(client: QueryClient, path: Parent, affected: Affected) {
  const { commentId, parentCommentId, changesCounts } = affected
  await Promise.all([
    refreshDiscussionPage(client, path, { commentId, parentCommentId }),
    parentCommentId && changesCounts ? refreshDiscussionPage(client, path, { commentId: parentCommentId }) : undefined,
    path.kind === "posts" && changesCounts ? refreshPostDiscussionCounts(client, path.parentId) : undefined
  ])
}

/** Stays pending until the affected page shows the change. */
function changeDiscussion<T>(path: Parent, send: (input: T) => Promise<unknown>, affectedBy: (input: T) => Affected) {
  return mutationOptions({
    mutationFn: send,
    onSuccess: (_data, input, _context, { client }) => refreshAffected(client, path, affectedBy(input)),
    onError: (_error, input, _context, { client }) => {
      void refreshAffected(client, path, affectedBy(input))
    }
  })
}

export function createCommentMutation(path: Parent, account: ReturnType<typeof sessionScope>) {
  return mutationOptions({
    mutationKey: createCommentKey(path, account),
    // A failed comment keeps its text until the member sends or restores it, as in Messages.
    gcTime: Number.POSITIVE_INFINITY,
    // Preserve ordering of a single member's authoritative count responses.
    scope: { id: `create-comment-${path.kind}-${path.parentId}-${account}` },
    mutationFn: (input: CreateCommentInput, { client }) => {
      if (!account || account !== sessionScope(client.getQueryData(sessionQuery.queryKey)))
        throw new Error("Session changed")
      return read(
        addComment({
          path,
          headers: tabHeaders,
          body: { text: input.text, parentCommentId: input.replyTo, requestId: input.requestId }
        })
      )
    },
    onSuccess: async (saved, input, _context, { client }) => {
      const sameSession = () => account === sessionScope(client.getQueryData(sessionQuery.queryKey))
      if (!sameSession()) return
      const target = discussionQuery(path, input.parentCommentId).queryKey
      const root = discussionQuery(path).queryKey
      await Promise.all([
        client.cancelQueries({ queryKey: target, exact: true }),
        input.parentCommentId ? client.cancelQueries({ queryKey: root, exact: true }) : undefined,
        path.kind === "posts"
          ? client.cancelQueries({ queryKey: postQuery(path.parentId).queryKey, exact: true })
          : undefined
      ])
      if (!sameSession()) return
      const needsRefresh = applySavedComment(client, path, saved)
      if (path.kind === "posts") {
        client.setQueryData(
          postQuery(path.parentId).queryKey,
          (post) => post && { ...post, commentCount: saved.commentCount }
        )
        applyPostDiscussionCounts(client, path.parentId, { commentCount: saved.commentCount })
      }
      // The server returned the new row and counts. Preserve the old cursor (the preceding
      // page's last item is unchanged) rather than eagerly fetching older replies. Only an
      // absent cache or an unusually late retry needs a targeted read.
      if (needsRefresh) void refreshDiscussionPage(client, path, { parentCommentId: input.parentCommentId })
    },
    onError: (_error, input, _context, { client }) => {
      if (account !== sessionScope(client.getQueryData(sessionQuery.queryKey))) return
      // The server might have stored this request even though the response was lost.
      void Promise.all([
        refreshDiscussionPage(client, path, { parentCommentId: input.parentCommentId }),
        input.parentCommentId ? refreshDiscussionPage(client, path, { commentId: input.parentCommentId }) : undefined,
        path.kind === "posts" ? refreshPostDiscussionCounts(client, path.parentId) : undefined
      ])
    }
  })
}

export function saveCommentMutation(path: Parent, commentId: string, parentCommentId?: string) {
  return changeDiscussion(
    path,
    (body: { text: string }) => command(editComment({ path: { ...path, commentId }, headers: tabHeaders, body })),
    () => ({ commentId, parentCommentId })
  )
}

export function deleteCommentMutation(path: Parent, parentCommentId?: string) {
  return changeDiscussion(
    path,
    (commentId: string) => command(deleteComment({ path: { ...path, commentId }, headers: tabHeaders })),
    (commentId) => ({ commentId, parentCommentId, changesCounts: true })
  )
}

export function reactionMutation(path: Parent, commentId: string, parentCommentId?: string) {
  return mutationOptions({
    ...changeDiscussion(
      path,
      (emoji: Reaction | null) =>
        command(setDiscussionReaction({ path, headers: tabHeaders, body: { commentId, emoji } })),
      () => ({ commentId, parentCommentId })
    ),
    // One at a time, so that a quick change of mind is saved last.
    scope: { id: `react-${commentId}` }
  })
}

export type PostReactionChoice = { emoji: Reaction; active: boolean }
export const postReactionMutationKey = (postId: string, account: ReturnType<typeof sessionScope>) => [
  "post-reaction",
  postId,
  account
]

export function postReactionMutation(path: Parent, account: ReturnType<typeof sessionScope>) {
  return mutationOptions({
    mutationKey: postReactionMutationKey(path.parentId, account),
    // Serialize writes to one Post so their aggregate responses arrive in order. Each emoji has its own pending state.
    scope: { id: `post-reaction-${path.parentId}-${account}` },
    mutationFn: (body: PostReactionChoice, { client }) => {
      if (!account || account !== sessionScope(client.getQueryData(sessionQuery.queryKey)))
        throw new Error("Session changed")
      return read(setPostReaction({ path: { parentId: path.parentId }, headers: tabHeaders, body }))
    },
    onSuccess: async ({ reactions }, _body, _context, { client }) => {
      const sameSession = () => account === sessionScope(client.getQueryData(sessionQuery.queryKey))
      if (!sameSession()) return
      const discussion = discussionQuery(path)
      const detail = postQuery(path.parentId)
      await Promise.all([
        client.cancelQueries({ queryKey: discussion.queryKey, exact: true }),
        client.cancelQueries({ queryKey: detail.queryKey, exact: true })
      ])
      if (!sameSession()) return
      client.setQueryData(
        discussion.queryKey,
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page, i) => (i === 0 ? { ...page, postReactions: reactions } : page))
          }
      )
      const reactionCount = reactions.reduce((total, reaction) => total + reaction.count, 0)
      client.setQueryData(detail.queryKey, (post) => post && { ...post, reactionCount })
      applyPostDiscussionCounts(client, path.parentId, { reactionCount })
    },
    onError: async (_error, _body, _context, { client }) => {
      if (account === sessionScope(client.getQueryData(sessionQuery.queryKey)))
        await refreshDiscussionPage(client, path)
    }
  })
}

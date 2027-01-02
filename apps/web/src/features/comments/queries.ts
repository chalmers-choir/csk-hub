import {
  listComments,
  type DiscussionPage,
  type ListCommentsData,
  type SavedDiscussionComment
} from "@csk-hub/api-client"
import { type InfiniteData, infiniteQueryOptions, type QueryClient, useQueryClient } from "@tanstack/react-query"
import { useEffect } from "react"
import { isUnauthenticated, isUnavailable, read } from "@/core/api-client/result"
import { sessionQuery, sessionScope } from "@/core/auth/session"
import { eventsQueryKey } from "@/features/events/queries"
import { postsQueryKey } from "@/features/posts/queries"
import { prefetchTextReferences } from "@/features/references/queries"

export type Parent = ListCommentsData["path"]
export type DiscussionData = InfiniteData<DiscussionPage, string | undefined>

const DISCUSSION_REFRESH_MS = 30_000
const REPLY_PAGE_SIZE = 10

export function discussionQuery(path: Parent, parentCommentId?: string) {
  const parentKey = path.kind === "posts" ? postsQueryKey : eventsQueryKey
  return infiniteQueryOptions({
    queryKey: [...parentKey, "discussion", path.parentId, ...(parentCommentId ? ["replies", parentCommentId] : [])],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ client, pageParam, signal }) => {
      const scope = sessionScope(client.getQueryData(sessionQuery.queryKey))
      const page = await readDiscussionPage(path, pageParam, signal, parentCommentId)
      if (scope && !signal.aborted && scope === sessionScope(client.getQueryData(sessionQuery.queryKey)))
        prefetchTextReferences(
          client,
          scope,
          page.items.map(({ text }) => text)
        )
      return page
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: (query) => (query.state.data?.pages.length === 1 ? DISCUSSION_REFRESH_MS : false)
  })
}

/** A changed cursor would leave a gap or a duplicate in the loaded tail. Refresh the whole chain in that case. */
export function replaceDiscussionPage(data: DiscussionData, index: number, page: DiscussionPage) {
  if (index < data.pages.length - 1 && page.nextCursor !== data.pages[index]?.nextCursor) return null
  return { ...data, pages: data.pages.map((stored, i) => (i === index ? page : stored)) }
}

function readDiscussionPage(path: Parent, cursor: string | undefined, signal: AbortSignal, parentCommentId?: string) {
  return read(
    listComments({
      path,
      query: { cursor, parentCommentId, limit: parentCommentId ? REPLY_PAGE_SIZE : undefined },
      signal
    })
  )
}

export async function refreshDiscussionPage(
  client: QueryClient,
  path: Parent,
  options: { commentId?: string; parentCommentId?: string; polling?: boolean; signal?: AbortSignal } = {},
  loadPage = readDiscussionPage
) {
  const queryKey = discussionQuery(path, options.parentCommentId).queryKey
  const filter = { queryKey, exact: true }
  const stored = client.getQueryData<DiscussionData>(queryKey)
  if (!stored) {
    if (!options.polling && client.getQueryState(queryKey)) {
      await client.cancelQueries(filter)
      await client.invalidateQueries(filter)
    }
    return
  }
  const scope = sessionScope(client.getQueryData(sessionQuery.queryKey))
  const sameSession = () => scope === sessionScope(client.getQueryData(sessionQuery.queryKey))
  const index = options.commentId
    ? stored.pages.findIndex((page) => page.items.some((comment) => comment.id === options.commentId))
    : 0
  if (index < 0) return
  if (client.getQueryState(queryKey)?.fetchStatus !== "idle") {
    if (!options.polling) await client.invalidateQueries(filter)
    return
  }
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(15_000)])
    : AbortSignal.timeout(15_000)
  try {
    const page = await loadPage(path, stored.pageParams[index], signal, options.parentCommentId)
    if (!sameSession() || options.signal?.aborted) return
    if (scope && !signal.aborted)
      prefetchTextReferences(
        client,
        scope,
        page.items.map(({ text }) => text)
      )
    if (client.getQueryData(queryKey) !== stored || client.getQueryState(queryKey)?.fetchStatus !== "idle") {
      if (!options.polling) await client.invalidateQueries(filter)
      return
    }
    const next = replaceDiscussionPage(stored, index, page)
    if (!next) await client.invalidateQueries(filter)
    else client.setQueryData(queryKey, next)
  } catch (error) {
    if (!sameSession() || options.signal?.aborted) return
    const refused = isUnavailable(error) || isUnauthenticated(error)
    if (refused) {
      const refusedReads = options.parentCommentId ? filter : { queryKey }
      await client.cancelQueries(refusedReads)
      if (!sameSession()) return
      // A refused refresh must not leave the historical pages visible, even if the following request fails.
      for (const cached of client.getQueryCache().findAll(refusedReads)) cached.setState({ data: undefined })
    }
    if (refused || !options.polling) await client.invalidateQueries(filter)
  }
}

/** Once history is expanded, poll only the newest page. A normal revisit still refreshes the loaded history. */
export function useDiscussionHeadRefresh({ kind, parentId }: Parent, expanded: boolean, parentCommentId?: string) {
  const client = useQueryClient()
  useEffect(() => {
    if (!expanded) return
    const closing = new AbortController()
    let refreshing = false
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible" || refreshing) return
      refreshing = true
      void refreshDiscussionPage(
        client,
        { kind, parentId },
        { polling: true, signal: closing.signal, parentCommentId }
      ).finally(() => {
        refreshing = false
      })
    }, DISCUSSION_REFRESH_MS)
    return () => {
      clearInterval(timer)
      closing.abort()
    }
  }, [client, expanded, kind, parentId, parentCommentId])
}

/** Apply the server's returned row without manufacturing cursor boundaries or replacing unrelated rows. */
export function applySavedComment(client: QueryClient, path: Parent, saved: SavedDiscussionComment) {
  const row = saved.comment
  const scope = sessionScope(client.getQueryData(sessionQuery.queryKey))
  if (scope) prefetchTextReferences(client, scope, [row.text])
  const rootId = row.parentCommentId ?? undefined
  const targetKey = discussionQuery(path, rootId).queryKey
  let needsRefresh = false
  client.setQueryData<DiscussionData>(targetKey, (stored) => {
    if (!stored) {
      needsRefresh = true
      return { pages: [{ items: [row], postReactions: [], nextCursor: null }], pageParams: [undefined] }
    }
    const found = stored.pages.some((page) => page.items.some(({ id }) => id === row.id))
    const lastHead = stored.pages[0]?.items.at(-1)
    if (!found && lastHead && row.createdAt < lastHead.createdAt) {
      // A retry may acknowledge a much older row outside the currently loaded head.
      needsRefresh = true
      return stored
    }
    return {
      ...stored,
      pages: stored.pages.map((page, index) => {
        if (found) return { ...page, items: page.items.map((item) => (item.id === row.id ? row : item)) }
        if (index !== 0) return page
        const items = [row, ...page.items].toSorted(
          (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)
        )
        return { ...page, items }
      })
    }
  })
  if (rootId && saved.parentReplyCount !== null) {
    const replyCount = saved.parentReplyCount
    client.setQueryData<DiscussionData>(
      discussionQuery(path).queryKey,
      (stored) =>
        stored && {
          ...stored,
          pages: stored.pages.map((page) => ({
            ...page,
            items: page.items.map((item) => (item.id === rootId ? { ...item, replyCount } : item))
          }))
        }
    )
  }
  return needsRefresh
}

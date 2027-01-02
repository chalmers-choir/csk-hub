import {
  getEditablePost,
  getPost,
  getPostComposeOptions,
  getPostUnread,
  listLatestPosts,
  listNewsFeed,
  listOwnDrafts,
  markPostRead,
  type NewsFeedPage
} from "@csk-hub/api-client"
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  useQuery,
  useQueryClient
} from "@tanstack/react-query"
import { useEffect } from "react"
import { z } from "zod"
import { activeContentLocale } from "@/core/i18n/locale-cookie"
import { BRIEFLY_FRESH } from "@/core/api-client/freshness"
import { read } from "@/core/api-client/result"
import { prefetchDocumentReferences, prefetchReferenceTargets } from "@/features/references/queries"
import { sessionQuery, sessionScope } from "@/core/auth/session"
import { firstSearchParam, searchParam } from "@/core/navigation/search"
import { postPreviewReferences } from "./post-preview"

/** Every Posts read, so a Posts change refreshes them together. */
export const postsQueryKey = ["posts"] as const
/** The feed pages, which carry the reader's unread marks. */
export const newsFeedQueryKey = [...postsQueryKey, "feed"] as const
export const latestUnreadPostsQueryKey = [...postsQueryKey, "latest-unread"] as const
export const postUnreadQueryKey = [...postsQueryKey, "unread"] as const

function published<T extends { publishedAt: string; editedAt: string | null }>({ publishedAt, editedAt, ...entry }: T) {
  return {
    ...entry,
    publishedAt: new Date(publishedAt),
    editedAt: editedAt ? new Date(editedAt) : null
  }
}

export const newPostSearch = z.object({ publisher: searchParam(z.union([z.uuid(), z.literal("personal")])) })

/** The News page's address: `?query=` holds the feed's search words, trimmed, and is left out when empty. */
export const newsSearch = z.object({
  query: firstSearchParam(z.string().transform((query) => query.trim().slice(0, 200) || undefined))
})

export type NewsFeedItem = ReturnType<typeof published<NewsFeedPage["items"][number]>>
type FeedPage = Omit<NewsFeedPage, "items" | "pinnedItems"> & {
  items: NewsFeedItem[]
  pinnedItems: NewsFeedItem[]
  permissions: { create: boolean }
}
type FeedData = InfiniteData<FeedPage>

const scopeOf = (client: QueryClient) => sessionScope(client.getQueryData(sessionQuery.queryKey))
const pendingReads = new WeakMap<QueryClient, { ids: Set<string>; active: number; scope: ReturnType<typeof scopeOf> }>()
const pendingState = (client: QueryClient) => {
  const state = pendingReads.get(client)
  return state?.scope === scopeOf(client) ? state : undefined
}
const pending = (client: QueryClient) => pendingState(client)?.ids

function markRead(entries: NewsFeedItem[], ids: ReadonlySet<string>) {
  return entries.map((entry) => (entry.unread && ids.has(entry.id) ? { ...entry, unread: false } : entry))
}

function markPageRead(page: FeedPage, ids: ReadonlySet<string>): FeedPage {
  return { ...page, items: markRead(page.items, ids), pinnedItems: markRead(page.pinnedItems ?? [], ids) }
}

/** Mark only Posts actually displayed, including the cached article before its detail request finishes.
 * Duplicate mounts share the pending request. Leave cursor positions untouched while changing marks.
 */
export async function markDisplayedPostRead(
  client: QueryClient,
  postId: string,
  send: () => Promise<{ data?: { changed: boolean }; response?: { ok: boolean } }> = () =>
    markPostRead({ path: { postId }, signal: AbortSignal.timeout(15_000) })
) {
  const state = pendingState(client) ?? { ids: new Set<string>(), active: 0, scope: scopeOf(client) }
  if (state.ids.has(postId)) return
  pendingReads.set(client, state)
  state.ids.add(postId)
  state.active++
  const feeds = client.getQueriesData<FeedData>({ queryKey: newsFeedQueryKey })
  const latest = client.getQueriesData<LatestPosts>({ queryKey: latestUnreadPostsQueryKey })
  const fromHome = latest.some(([, items]) => items?.some(({ id }) => id === postId))
  const fromFeed = feeds.some(([, data]) =>
    data?.pages.some((page) =>
      [...page.items, ...(page.pinnedItems ?? [])].some((item) => item.id === postId && item.unread)
    )
  )
  const wasUnread = Boolean(fromHome || fromFeed)
  await client.cancelQueries({ queryKey: newsFeedQueryKey })
  await client.cancelQueries({ queryKey: latestUnreadPostsQueryKey })
  await client.cancelQueries({ queryKey: postUnreadQueryKey })
  if (state.scope !== scopeOf(client)) {
    if (pendingReads.get(client) === state) pendingReads.delete(client)
    return
  }
  const one = new Set([postId])
  client.setQueriesData<FeedData>(
    { queryKey: newsFeedQueryKey },
    (data) => data && { ...data, pages: data.pages.map((page) => markPageRead(page, one)) }
  )
  client.setQueriesData<LatestPosts>({ queryKey: latestUnreadPostsQueryKey }, (posts) =>
    posts?.filter(({ id }) => id !== postId)
  )
  const before = client.getQueryData<{ count: number; nextChangeAt: number | null }>(postUnreadQueryKey)
  if (wasUnread && before) {
    client.setQueryData(postUnreadQueryKey, { ...before, count: Math.max(0, before.count - 1) })
  }
  try {
    const result = await send()
    if (!result.data || !result.response?.ok) throw new Error("Read failed")
  } catch {
    if (state.scope !== scopeOf(client)) return
    state.ids.delete(postId)
    // Restore just this mark, not whole query snapshots that might overwrite another read or a live refresh.
    for (const [key, old] of feeds) {
      if (
        !old?.pages.some((page) =>
          [...page.items, ...(page.pinnedItems ?? [])].some((item) => item.id === postId && item.unread)
        )
      )
        continue
      const restore = (entries: NewsFeedItem[]) =>
        entries.map((item) => (item.id === postId ? { ...item, unread: true } : item))
      client.setQueryData<FeedData>(
        key,
        (data) =>
          data && {
            ...data,
            pages: data.pages.map((page) => ({
              ...page,
              items: restore(page.items),
              pinnedItems: restore(page.pinnedItems ?? [])
            }))
          }
      )
    }
    for (const [key, items] of latest) {
      const fromHome = items?.find(({ id }) => id === postId)
      if (fromHome)
        client.setQueryData<LatestPosts>(
          key,
          (posts) =>
            posts &&
            [...posts.filter(({ id }) => id !== postId), fromHome]
              .sort((a, b) => b.publishedAt.getTime() - a.publishedAt.getTime())
              .slice(0, LATEST_POSTS_LIMIT)
        )
    }
    if (wasUnread && before)
      client.setQueryData(
        postUnreadQueryKey,
        (count: typeof before) => count && { ...count, count: count.count + (before.count > 0 ? 1 : 0) }
      )
  } finally {
    state.active--
    // A successful changed:false can mean another tab already read it. Always reconcile with the server.
    // Wait for other local reads so a reconciliation cannot undo their pending optimism.
    if (!state.active && pendingReads.get(client) === state) {
      pendingReads.delete(client)
      if (state.scope === scopeOf(client)) {
        void client.invalidateQueries({ queryKey: postUnreadQueryKey })
        void client.invalidateQueries({ queryKey: newsFeedQueryKey })
        void client.invalidateQueries({ queryKey: latestUnreadPostsQueryKey })
      }
    }
  }
}

/** The News feed, unread first for the personal feed, a page at a time; with `query`, only matching Posts. */
export function newsFeedQuery(query: string, scope: "personal" | "all" = "personal", locale = activeContentLocale()) {
  return infiniteQueryOptions({
    queryKey: [...newsFeedQueryKey, scope, query, locale],
    staleTime: BRIEFLY_FRESH,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal, client }) => {
      const account = scopeOf(client)
      const page = await read(
        listNewsFeed({ query: { query: query || undefined, cursor: pageParam, scope, locale }, signal })
      )
      const result = { ...page, items: page.items.map(published), pinnedItems: (page.pinnedItems ?? []).map(published) }
      if (account && !signal.aborted && scopeOf(client) === account)
        prefetchReferenceTargets(
          client,
          account,
          [...result.items, ...result.pinnedItems].flatMap(({ body }) =>
            postPreviewReferences(body, globalThis.location?.origin ?? "")
          )
        )
      const ids = pending(client)
      return ids?.size ? markPageRead(result, ids) : result
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined
  })
}

/** A Post as a News feed already loaded it: all its page shows, except what the reader may do with it. */
export function postFromFeed(queryClient: QueryClient, postId: string, locale = activeContentLocale()) {
  return queryClient
    .getQueriesData<InfiniteData<{ items: NewsFeedItem[]; pinnedItems?: NewsFeedItem[] }>>({
      queryKey: newsFeedQueryKey,
      predicate: ({ queryKey }) => queryKey.at(-1) === locale
    })
    .flatMap(([, feed]) => feed?.pages ?? [])
    .flatMap((page) => [...(page.pinnedItems ?? []), ...page.items])
    .find((post) => post.id === postId)
}

export function ownDraftsQuery(locale = activeContentLocale()) {
  return queryOptions({
    queryKey: [...postsQueryKey, "drafts", locale],
    staleTime: BRIEFLY_FRESH,
    queryFn: async () =>
      (await read(listOwnDrafts({ query: { locale } }))).items.map((draft) => ({
        ...draft,
        savedAt: new Date(draft.savedAt)
      }))
  })
}

const LATEST_POSTS_LIMIT = 3

export function latestPostsQuery(locale = activeContentLocale()) {
  return queryOptions({
    queryKey: [...latestUnreadPostsQueryKey, LATEST_POSTS_LIMIT, locale],
    staleTime: BRIEFLY_FRESH,
    queryFn: async ({ client }) =>
      (await read(listLatestPosts({ query: { limit: LATEST_POSTS_LIMIT, unread: "true", locale } }))).items
        .filter(({ id }) => !pending(client)?.has(id))
        .map(published)
  })
}

type LatestPosts = Omit<NewsFeedItem, "body" | "targets" | "unread">[]

export function latestPostsQueryFromCache(queryClient: QueryClient) {
  const feed = queryClient.getQueryState(newsFeedQuery("").queryKey)
  const pages = feed?.data?.pages
  const entries = pages?.flatMap((page) => page.items)
  const unread = entries?.filter((entry) => entry.unread)
  // Unread posts come first, so reaching the read section also proves the Home list is complete.
  const complete =
    unread &&
    (unread.length >= LATEST_POSTS_LIMIT ||
      entries?.some((entry) => !entry.unread) ||
      pages?.at(-1)?.nextCursor === null)
  return {
    ...latestPostsQuery(),
    initialData: () =>
      !feed?.isInvalidated && !pending(queryClient)?.size && complete
        ? unread
            .slice(0, LATEST_POSTS_LIMIT)
            .map(({ body: _body, targets: _targets, unread: _unread, ...post }) => post)
        : undefined,
    initialDataUpdatedAt: feed?.dataUpdatedAt
  }
}

/** A discussion write changes one Post's counters, not the feed ordering, membership or cursor. */
export async function refreshPostDiscussionCounts(client: QueryClient, postId: string) {
  const query = postQuery(postId)
  const scope = scopeOf(client)
  try {
    await client.cancelQueries({ queryKey: query.queryKey, exact: true })
    if (scope !== scopeOf(client)) return
    const { commentCount, reactionCount } = await client.fetchQuery(query)
    if (scope !== scopeOf(client)) return
    applyPostDiscussionCounts(client, postId, { commentCount, reactionCount })
  } catch {
    if (scope === scopeOf(client)) {
      void client.invalidateQueries({ queryKey: newsFeedQueryKey })
      void client.invalidateQueries({ queryKey: latestUnreadPostsQueryKey })
    }
  }
}

export function applyPostDiscussionCounts(
  client: QueryClient,
  postId: string,
  counts: Partial<{ commentCount: number; reactionCount: number }>
) {
  const update = <T extends { id: string; commentCount: number; reactionCount: number }>(entry: T) =>
    entry.id === postId ? { ...entry, ...counts } : entry
  client.setQueriesData<FeedData>(
    { queryKey: newsFeedQueryKey },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          items: page.items.map(update),
          pinnedItems: page.pinnedItems.map(update)
        }))
      }
  )
  client.setQueriesData<LatestPosts>({ queryKey: latestUnreadPostsQueryKey }, (items) => items?.map(update))
}

export function postQuery(postId: string, locale = activeContentLocale()) {
  return queryOptions({
    queryKey: [...postsQueryKey, "post", postId, locale],
    queryFn: async ({ client, signal }) => {
      const account = scopeOf(client)
      const post = published(await read(getPost({ path: { postId }, query: { locale }, signal })))
      if (account && !signal.aborted && scopeOf(client) === account)
        prefetchDocumentReferences(client, account, [post.body], true)
      return post
    }
  })
}

export function editablePostQuery(postId: string) {
  return queryOptions({
    queryKey: [...postsQueryKey, "edit", postId],
    queryFn: async () => {
      const { post, options } = await read(getEditablePost({ path: { postId } }))
      return { post: { ...post, savedAt: new Date(post.savedAt) }, options }
    }
  })
}

export const composeOptionsQuery = queryOptions({
  queryKey: [...postsQueryKey, "compose-options"],
  queryFn: () => read(getPostComposeOptions())
})

export const postUnreadQuery = queryOptions({
  queryKey: postUnreadQueryKey,
  staleTime: BRIEFLY_FRESH,
  queryFn: async ({ client }) => {
    const unread = await read(getPostUnread())
    // While a read is pending the response may precede or include its server transaction.
    // Keep the optimistic count until the last pending request reconciles.
    const cached = client.getQueryData<{ count: number; nextChangeAt: number | null }>(postUnreadQueryKey)
    if (pending(client)?.size && cached) return cached
    return { count: unread.count, nextChangeAt: unread.nextChangeAt ? Date.parse(unread.nextChangeAt) : null }
  }
})

// setTimeout's longest delay; a later change is rescheduled when this one fires.
const MAX_DELAY = 2_147_000_000

/**
 * The caller's unread Posts, for the navigation badge; undefined while loading. When a Post next
 * enters or leaves the 30-day unread horizon, the count and the feed's marks refresh, rather than
 * polling for it.
 */
export function usePostUnreadCount() {
  const queryClient = useQueryClient()
  const { data } = useQuery(postUnreadQuery)
  const at = data?.nextChangeAt ?? null
  useEffect(() => {
    if (at === null) return
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      const remaining = at - Date.now() + 100
      if (remaining > 0) {
        timer = setTimeout(schedule, Math.min(remaining, MAX_DELAY))
        return
      }
      void queryClient.invalidateQueries({ queryKey: postUnreadQueryKey })
      void queryClient.invalidateQueries({ queryKey: newsFeedQueryKey })
      void queryClient.invalidateQueries({ queryKey: latestUnreadPostsQueryKey })
    }
    schedule()
    return () => clearTimeout(timer)
  }, [at, queryClient])
  return data?.count
}

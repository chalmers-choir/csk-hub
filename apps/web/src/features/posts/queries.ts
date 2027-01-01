import {
  getEditablePost,
  getPost,
  getPostComposeOptions,
  getPostUnread,
  listLatestPosts,
  listNewsFeed,
  listOwnDrafts,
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
import { read } from "@/core/api-client/result"
import { firstSearchParam, searchParam } from "@/core/navigation/search"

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

/** The News feed, unread first for the personal feed, a page at a time; with `query`, only matching Posts. */
export function newsFeedQuery(query: string, scope: "personal" | "all" = "personal") {
  return infiniteQueryOptions({
    queryKey: [...newsFeedQueryKey, scope, query],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const page = await read(listNewsFeed({ query: { query: query || undefined, cursor: pageParam, scope }, signal }))
      return { ...page, items: page.items.map(published), pinnedItems: (page.pinnedItems ?? []).map(published) }
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined
  })
}

/** A Post as a News feed already loaded it: all its page shows, except what the reader may do with it. */
export function postFromFeed(queryClient: QueryClient, postId: string) {
  return queryClient
    .getQueriesData<InfiniteData<{ items: NewsFeedItem[]; pinnedItems?: NewsFeedItem[] }>>({
      queryKey: newsFeedQueryKey
    })
    .flatMap(([, feed]) => feed?.pages ?? [])
    .flatMap((page) => [...(page.pinnedItems ?? []), ...page.items])
    .find((post) => post.id === postId)
}

export const ownDraftsQuery = queryOptions({
  queryKey: [...postsQueryKey, "drafts"],
  queryFn: async () =>
    (await read(listOwnDrafts())).items.map((draft) => ({ ...draft, savedAt: new Date(draft.savedAt) }))
})

const LATEST_POSTS_LIMIT = 3

export const latestPostsQuery = queryOptions({
  queryKey: [...latestUnreadPostsQueryKey, LATEST_POSTS_LIMIT],
  queryFn: async () =>
    (await read(listLatestPosts({ query: { limit: LATEST_POSTS_LIMIT, unread: "true" } }))).items.map(published)
})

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
    ...latestPostsQuery,
    initialData: () =>
      !feed?.isInvalidated && complete
        ? unread
            .slice(0, LATEST_POSTS_LIMIT)
            .map(({ body: _body, targets: _targets, unread: _unread, ...post }) => post)
        : undefined,
    initialDataUpdatedAt: feed?.dataUpdatedAt
  }
}

export function postQuery(postId: string) {
  return queryOptions({
    queryKey: [...postsQueryKey, "post", postId],
    queryFn: async () => published(await read(getPost({ path: { postId } })))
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
  queryFn: async () => {
    const unread = await read(getPostUnread())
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

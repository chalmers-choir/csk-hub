import { ACTIVE_ONLY } from "@csk-hub/shared/shared/visibility"
import { expect, test } from "bun:test"
import { QueryClient } from "@tanstack/react-query"
import {
  applyPostDiscussionCounts,
  latestPostsQuery,
  latestPostsQueryFromCache,
  markDisplayedPostRead,
  newsFeedQuery,
  postFromFeed,
  postUnreadQueryKey
} from "./queries"

const feed = newsFeedQuery("")
const entry = (id: string, unread: boolean) => ({
  id,
  unread,
  title: id,
  locale: "sv" as const,
  originalLocale: "sv" as const,
  authorName: null,
  commentCount: 0,
  reactionCount: 0,
  authorImage: null,
  authorIsFormer: false,
  showAuthor: false,
  publisher: null,
  audienceAll: true,
  audienceMembership: ACTIVE_ONLY,
  lastEditorName: null,
  lastEditorRecorded: false,
  publishedAt: new Date(),
  pinnedAt: null,
  editedAt: null,
  targets: [],
  body: { type: "doc", content: [] }
})

test("Home uses only the newest unread posts from an unsearched personal feed", async () => {
  const client = new QueryClient()
  function cache(items: ReturnType<typeof entry>[], nextCursor: string | null) {
    client.setQueryData(feed.queryKey, {
      pageParams: [undefined],
      pages: [{ items, pinnedItems: [], nextCursor, permissions: { create: true } }]
    })
  }
  cache([entry("new", true), entry("old", true)], "more")
  expect(latestPostsQueryFromCache(client).initialData()).toBeUndefined()

  cache([entry("new", true), entry("old", true), entry("read", false)], "more")
  expect(
    latestPostsQueryFromCache(client)
      .initialData()
      ?.map(({ id }) => id)
  ).toEqual(["new", "old"])

  cache([entry("one", true), entry("two", true), entry("three", true), entry("four", true)], "more")
  expect(
    latestPostsQueryFromCache(client)
      .initialData()
      ?.map(({ id }) => id)
  ).toEqual(["one", "two", "three"])
  await client.invalidateQueries({ queryKey: feed.queryKey })
  expect(latestPostsQueryFromCache(client).initialData()).toBeUndefined()

  cache([entry("read", false)], "more")
  expect(latestPostsQueryFromCache(client).initialData()).toEqual([])
})

test("a Post is found on any loaded page of any News feed", () => {
  const client = new QueryClient()
  expect(postFromFeed(client, "older")).toBeUndefined()
  const page = (id: string) => ({
    items: [entry(id, false)],
    pinnedItems: [],
    nextCursor: null,
    permissions: { create: true }
  })
  client.setQueryData(feed.queryKey, { pageParams: [undefined], pages: [page("newest")] })
  client.setQueryData(newsFeedQuery("concert", "all").queryKey, {
    pageParams: [undefined, "more"],
    pages: [page("newest"), page("older")]
  })
  expect(postFromFeed(client, "older")?.title).toBe("older")
  expect(postFromFeed(client, "unknown")).toBeUndefined()
})

test("optimistically reads all cached copies, including pins, without changing pagination, then rolls back only a failed read", async () => {
  const client = new QueryClient()
  const items = [entry("one", true), entry("two", true), entry("admin-only", false)]
  const data = {
    pageParams: [undefined],
    pages: [{ items, pinnedItems: [entry("one", true)], nextCursor: "frozen", permissions: { create: true } }]
  }
  client.setQueryData(feed.queryKey, data)
  const search = newsFeedQuery("one", "all")
  client.setQueryData(search.queryKey, data)
  client.setQueryData(latestPostsQuery().queryKey, items.slice(0, 2))
  client.setQueryData(postUnreadQueryKey, { count: 2, nextChangeAt: null })
  const slow = Promise.withResolvers<{ data: { changed: boolean }; response: { ok: boolean } }>()
  const other = Promise.withResolvers<{ data: { changed: boolean }; response: { ok: boolean } }>()
  const started = Promise.withResolvers<void>()
  const startedOther = Promise.withResolvers<void>()
  const firstRead = markDisplayedPostRead(client, "one", () => {
    started.resolve()
    return slow.promise
  })
  await started.promise
  await markDisplayedPostRead(client, "one", () => {
    throw new Error("duplicate request")
  })
  const secondRead = markDisplayedPostRead(client, "two", () => {
    startedOther.resolve()
    return other.promise
  })
  await startedOther.promise
  for (const key of [feed.queryKey, search.queryKey]) {
    const page = client.getQueryData<typeof data>(key)?.pages[0]
    expect(page?.items.map(({ unread }) => unread)).toEqual([false, false, false])
    expect(page?.pinnedItems[0]?.unread).toBe(false)
    expect(page?.nextCursor).toBe("frozen")
  }
  expect(client.getQueryData(latestPostsQuery().queryKey)).toEqual([])
  expect(client.getQueryData(postUnreadQueryKey)).toMatchObject({ count: 0 })
  other.resolve({ data: { changed: false }, response: { ok: true } })
  await secondRead
  slow.reject(new Error("offline"))
  await firstRead
  expect(client.getQueryData<typeof data>(feed.queryKey)?.pages[0]?.items.map(({ unread }) => unread)).toEqual([
    true,
    false,
    false
  ])
  expect(client.getQueryData<typeof data>(feed.queryKey)?.pages[0]?.pinnedItems[0]?.unread).toBe(true)
  expect(client.getQueryData(latestPostsQuery().queryKey)?.map(({ id }) => id)).toEqual(["one"])
  expect(client.getQueryData(postUnreadQueryKey)).toMatchObject({ count: 1 })
  await markDisplayedPostRead(client, "admin-only", async () => ({ data: { changed: false }, response: { ok: true } }))
  expect(client.getQueryData(postUnreadQueryKey)).toMatchObject({ count: 1 })
})

test("discussion counts update all copies of just that post without moving cursors or read marks", () => {
  const client = new QueryClient()
  const items = [entry("one", true), entry("two", false)]
  const data = {
    pageParams: [undefined],
    pages: [{ items, pinnedItems: [entry("one", true)], nextCursor: "next", permissions: { create: true } }]
  }
  const search = newsFeedQuery("one", "all")
  client.setQueryData(feed.queryKey, data)
  client.setQueryData(search.queryKey, data)
  client.setQueryData(latestPostsQuery().queryKey, items)
  applyPostDiscussionCounts(client, "one", { commentCount: 4, reactionCount: 2 })
  for (const key of [feed.queryKey, search.queryKey]) {
    const page = client.getQueryData<typeof data>(key)?.pages[0]
    expect(page?.nextCursor).toBe("next")
    expect(page?.items[0]).toMatchObject({ id: "one", unread: true, commentCount: 4, reactionCount: 2 })
    expect(page?.pinnedItems[0]).toMatchObject({ id: "one", unread: true, commentCount: 4, reactionCount: 2 })
    expect(page?.items[1]).toEqual(items[1])
  }
  expect(client.getQueryData(latestPostsQuery().queryKey)?.[0]).toMatchObject({ commentCount: 4, reactionCount: 2 })
})

test("cached Post titles and initial Home content are selected only for the requested browser locale", () => {
  const client = new QueryClient()
  const sv = entry("same", true)
  const en = { ...sv, title: "English", locale: "en" as const }
  for (const [locale, item] of [
    ["sv", sv],
    ["en", en]
  ] as const) {
    client.setQueryData(newsFeedQuery("", "personal", locale).queryKey, {
      pageParams: [undefined],
      pages: [{ items: [item], pinnedItems: [], nextCursor: null, permissions: { create: true } }]
    })
  }
  expect(postFromFeed(client, "same", "en")?.title).toBe("English")
  expect(postFromFeed(client, "same", "sv")?.title).toBe("same")
  expect(postFromFeed(client, "same", "de")).toBeUndefined()
})

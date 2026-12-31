import { expect, test } from "bun:test"
import { QueryClient } from "@tanstack/react-query"
import { latestPostsQueryFromCache, newsFeedQuery } from "./queries"

const feed = newsFeedQuery("")
const entry = (id: string, unread: boolean) => ({
  id,
  unread,
  title: id,
  authorName: null,
  authorImage: null,
  showAuthor: false,
  publisher: null,
  audienceAll: true,
  lastEditorName: null,
  lastEditorRecorded: false,
  publishedAt: new Date(),
  editedAt: null,
  targets: [],
  body: { type: "doc", content: [] }
})

test("Home uses only the newest unread posts from an unsearched personal feed", async () => {
  const client = new QueryClient()
  function cache(items: ReturnType<typeof entry>[], nextCursor: string | null) {
    client.setQueryData(feed.queryKey, {
      pageParams: [undefined],
      pages: [{ items, nextCursor, permissions: { create: true } }]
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

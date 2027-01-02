import type { DiscussionComment, DiscussionPage } from "@csk-hub/api-client"
import { expect, test } from "bun:test"
import { QueryClient } from "@tanstack/react-query"
import { ApiRequestError } from "@/core/api-client/result"
import { applySavedComment, discussionQuery, refreshDiscussionPage, replaceDiscussionPage } from "./queries"

function page(nextCursor: string | null): DiscussionPage {
  return { items: [], postReactions: [], nextCursor }
}

test("refreshing a discussion page keeps the existing history and cursors when its boundary is unchanged", () => {
  const head = page("next")
  const history = page(null)
  const data = { pages: [head, history], pageParams: [undefined, "next"] }
  const refreshed = { ...head, postReactions: [{ emoji: "👍" as const, count: 2, mine: false }] }
  const result = replaceDiscussionPage(data, 0, refreshed)
  expect(result?.pages).toEqual([refreshed, history])
  expect(result?.pages[1]).toBe(history)
  expect(result?.pageParams).toBe(data.pageParams)
})

test("a changed boundary requires a fresh cursor chain instead of keeping a gap or duplicate", () => {
  const data = { pages: [page("next"), page("older"), page(null)], pageParams: [undefined, "next", "older"] }
  expect(replaceDiscussionPage(data, 0, page("different"))).toBeNull()
  expect(replaceDiscussionPage(data, 1, page("different"))).toBeNull()
  expect(replaceDiscussionPage(data, 2, page("more"))?.pages[2]?.nextCursor).toBe("more")
})

const path = { kind: "posts", parentId: "post" } as const

test("polling expanded history reads just the newest cursor and retains the earlier page", async () => {
  const client = new QueryClient()
  const { queryKey } = discussionQuery(path)
  const history = page(null)
  const cached = { pages: [page("next"), history], pageParams: [undefined, "next"] }
  client.setQueryData(queryKey, cached)
  const cursors: (string | undefined)[] = []
  await refreshDiscussionPage(client, path, { polling: true }, async (_, cursor) => {
    cursors.push(cursor)
    return { ...page("next"), postReactions: [{ emoji: "👍", mine: false, count: 1 }] }
  })
  expect(cursors).toEqual([undefined])
  const result = client.getQueryData<typeof cached>(queryKey)
  expect(result?.pages[0]?.postReactions).toEqual([{ emoji: "👍", mine: false, count: 1 }])
  expect(result?.pages[1]).toEqual(history)
})

test.each([401, 403, 404])("a refused head poll (%s) drops cached history", async (status) => {
  const client = new QueryClient()
  const { queryKey } = discussionQuery(path)
  client.setQueryData(queryKey, { pages: [page("next"), page(null)], pageParams: [undefined, "next"] })
  await refreshDiscussionPage(client, path, { polling: true }, () => Promise.reject(new ApiRequestError(status, {})))
  expect(client.getQueryData(queryKey)).toBeUndefined()
})

test("root and reply pages use separate caches and denied root access clears every cached thread", async () => {
  const client = new QueryClient()
  const rootKey = discussionQuery(path).queryKey
  const threadA = discussionQuery(path, "root-a").queryKey
  const threadB = discussionQuery(path, "root-b").queryKey
  const cached = { pages: [page(null)], pageParams: [undefined] }
  for (const key of [rootKey, threadA, threadB]) client.setQueryData(key, cached)
  await refreshDiscussionPage(client, path, { parentCommentId: "root-a" }, async (_, cursor, _signal, root) => {
    expect(root).toBe("root-a")
    expect(cursor).toBeUndefined()
    return page("older")
  })
  expect(client.getQueryData(rootKey)).toEqual(cached)
  expect(client.getQueryData(threadA)).toEqual({ pages: [page("older")], pageParams: [undefined] })
  expect(client.getQueryData(threadB)).toEqual(cached)
  await refreshDiscussionPage(client, path, { polling: true, parentCommentId: "root-a" }, () =>
    Promise.reject(new ApiRequestError(404, {}))
  )
  expect(client.getQueryData(threadA)).toBeUndefined()
  expect(client.getQueryData(rootKey)).toEqual(cached)
  expect(client.getQueryData(threadB)).toEqual(cached)
  await refreshDiscussionPage(client, path, { polling: true }, () => Promise.reject(new ApiRequestError(403, {})))
  expect(client.getQueryData(rootKey)).toBeUndefined()
  expect(client.getQueryData(threadB)).toBeUndefined()
})

test("server-confirmed replies append to the loaded newest page, keep its cursor and deduplicate on retry", () => {
  const client = new QueryClient()
  const item = (id: string, parentCommentId: string | null, date: string): DiscussionComment => ({
    id,
    parentCommentId,
    text: id,
    authorName: "Author",
    authorImage: null,
    authorIsFormer: false,
    createdAt: date,
    editedAt: null,
    canEdit: true,
    canDelete: true,
    deleted: false,
    replyCount: 0,
    reactions: []
  })
  const root = item("root", null, "2026-01-01")
  const other = item("other", null, "2026-01-02")
  const older = item("older", "root", "2026-01-03")
  const saved = item("new", "root", "2026-01-04")
  const rootKey = discussionQuery(path).queryKey
  const threadKey = discussionQuery(path, "root").queryKey
  const rootData = { pages: [{ ...page(null), items: [other, { ...root, replyCount: 10 }] }], pageParams: [undefined] }
  const history = { ...page("earlier"), items: [older] }
  client.setQueryData(rootKey, rootData)
  client.setQueryData(threadKey, { pages: [history], pageParams: [undefined] })
  const response = { comment: saved, commentCount: 13, parentReplyCount: 11 }
  expect(applySavedComment(client, path, response)).toBe(false)
  expect(applySavedComment(client, path, response)).toBe(false)
  expect(client.getQueryData(threadKey)).toEqual({
    pages: [{ ...history, items: [saved, older] }],
    pageParams: [undefined]
  })
  expect(client.getQueryData(rootKey)).toEqual({
    pages: [{ ...page(null), items: [other, { ...root, replyCount: 11 }] }],
    pageParams: [undefined]
  })
})

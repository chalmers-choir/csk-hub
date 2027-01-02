import { afterEach, beforeEach, expect, test } from "bun:test"
import { client } from "@csk-hub/api-client"
import { InfiniteQueryObserver, QueryClient } from "@tanstack/react-query"
import {
  conversationQuery,
  conversationsQueryKey,
  likelyConversations,
  refreshConversationMessages,
  refreshConversationReadPositions
} from "./queries"

const conversationId = "9d5c7a3e-0a51-4a0e-9b2b-4f7c8a2e1f10"
/** The Conversation's history on the server, oldest first; a page holds the latest `pageSize` before `before`. */
let history: number[]
const pageSize = 2
const requested: (number | null)[] = []
let receiptReads = 0
const receipt = { id: "reader", name: "Reader", image: null, lastReadSequence: 3, joinedAt: null }
const original = client.getConfig()

function page(before: number | null) {
  const window = history.filter((sequence) => before === null || sequence < before)
  const messages = window.slice(-pageSize)
  const hasOlder = window.length > pageSize
  const newestSequence = messages.at(-1) ?? 0
  return {
    kind: "direct",
    members: [],
    conversationId,
    otherMemberName: "Ada",
    otherMemberProfileId: null,
    canSend: true,
    messages: messages.map((sequence) => ({
      id: `message-${sequence}`,
      sequence,
      text: `Message ${sequence}`,
      sentAt: new Date(2026, 0, 1, 12, sequence).toISOString(),
      authorName: null,
      isOwnMessage: false
    })),
    hasOlder,
    nextBeforeSequence: hasOlder ? messages[0] : null,
    newestSequence,
    readToken: `token-${newestSequence}`
  }
}

beforeEach(() => {
  history = [1, 2, 3, 4, 5]
  requested.length = 0
  receiptReads = 0
  // The network is the boundary: the query runs against the real generated client.
  client.setConfig({
    baseUrl: "http://hub.test",
    fetch: Object.assign(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(new Request(input, init).url)
        if (url.pathname.endsWith("/receipts")) {
          receiptReads++
          return Response.json({ receipts: [receipt] })
        }
        const before = url.searchParams.get("before")
        requested.push(before === null ? null : Number(before))
        return Response.json(page(before === null ? null : Number(before)))
      },
      { preconnect: fetch.preconnect }
    )
  })
})
afterEach(() => client.setConfig(original))

const sequences = (conversation?: { messages: { sequence: number }[] }) =>
  conversation?.messages.map((message) => message.sequence)

test("a Conversation opens on its newest Messages and loads older ones above them", async () => {
  const queryClient = new QueryClient()
  const observer = new InfiniteQueryObserver(queryClient, conversationQuery(conversationId))
  await observer.refetch()
  const first = observer.getCurrentResult()
  expect(sequences(first.data)).toEqual([4, 5])
  expect(first.hasNextPage).toBe(true)

  const older = await observer.fetchNextPage()
  expect(sequences(older.data)).toEqual([2, 3, 4, 5])
  const oldest = await observer.fetchNextPage()
  expect(sequences(oldest.data)).toEqual([1, 2, 3, 4, 5])
  expect(oldest.hasNextPage).toBe(false)
  expect(requested).toEqual([null, 4, 2])
})

test("a Messaging refresh fetches the newest Messages and keeps the older ones loaded", async () => {
  const queryClient = new QueryClient()
  const observer = new InfiniteQueryObserver(queryClient, conversationQuery(conversationId))
  const unsubscribe = observer.subscribe(() => {})
  try {
    await observer.refetch()
    await observer.fetchNextPage()
    history.push(6)

    await queryClient.invalidateQueries({ queryKey: conversationsQueryKey })

    // The newest page reaches back to cover Message 4 again, then the next page follows on from it,
    // so the window has no gap and no repeat, and Message 2 stays loaded.
    const { data } = observer.getCurrentResult()
    expect(sequences(data)).toEqual([1, 2, 3, 4, 5, 6])
    expect(requested).toEqual([null, 4, null, 5, 3])
    // The read marker takes the newest page's sequence and token.
    expect(data).toMatchObject({ newestSequence: 6, readToken: "token-6" })
  } finally {
    unsubscribe()
  }
})

test.each<{ arrived: number[]; loaded: number[]; hasOlder: boolean }>([
  { arrived: [], loaded: [2, 3, 4, 5], hasOlder: true },
  // Pages hold a fixed number of Messages, so the newest page may reach a little past Message 4.
  { arrived: [6, 7, 8, 9, 10], loaded: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], hasOlder: false }
])("a refresh after $arrived.length new Messages keeps every loaded Message", async ({ arrived, loaded, hasOlder }) => {
  history = [1, 2, 3, 4, 5]
  const queryClient = new QueryClient()
  const observer = new InfiniteQueryObserver(queryClient, conversationQuery(conversationId))
  const unsubscribe = observer.subscribe(() => {})
  try {
    await observer.refetch()
    await observer.fetchNextPage()
    history.push(...arrived)

    await queryClient.invalidateQueries({ queryKey: conversationsQueryKey })

    const { data, hasNextPage } = observer.getCurrentResult()
    expect(sequences(data)).toEqual(loaded)
    expect(hasNextPage).toBe(hasOlder)
  } finally {
    unsubscribe()
  }
})

test.each([
  { arrived: [6], cursors: [null], expected: [2, 3, 4, 5, 6] },
  { arrived: [6, 7, 8, 9, 10], cursors: [null, 9, 7], expected: [2, 3, 4, 5, 6, 7, 8, 9, 10] }
])("a realtime refresh only requests the new Messages ($arrived)", async ({ arrived, cursors, expected }) => {
  const queryClient = new QueryClient()
  const observer = new InfiniteQueryObserver(queryClient, conversationQuery(conversationId))
  const unsubscribe = observer.subscribe(() => {})
  try {
    await observer.refetch()
    await observer.fetchNextPage()
    requested.length = 0
    history.push(...arrived)
    const sequence = Math.max(...arrived)

    await refreshConversationMessages(queryClient, conversationId, sequence)
    await refreshConversationMessages(queryClient, conversationId, sequence)

    const { data, hasNextPage } = observer.getCurrentResult()
    expect(requested).toEqual([...cursors])
    expect(sequences(data)).toEqual([...expected])
    expect(data).toMatchObject({ newestSequence: sequence, readToken: `token-${sequence}` })
    expect(hasNextPage).toBe(true)
    expect(sequences((await observer.fetchNextPage()).data)).toEqual([1, ...expected])
  } finally {
    unsubscribe()
  }
})

test("receipt activity fetches a compact projection, not loaded message pages", async () => {
  const queryClient = new QueryClient()
  const observer = new InfiniteQueryObserver(queryClient, conversationQuery(conversationId))
  const unsubscribe = observer.subscribe(() => {})
  try {
    await observer.refetch()
    await observer.fetchNextPage()
    const previous = observer.getCurrentResult().data
    const historyReads = requested.length
    await refreshConversationReadPositions(queryClient, conversationId)
    expect(receiptReads).toBe(1)
    expect(requested).toHaveLength(historyReads)
    expect(observer.getCurrentResult().data?.receipts).toEqual([receipt])
    expect(sequences(observer.getCurrentResult().data)).toEqual(sequences(previous))
    expect(observer.getCurrentResult().data?.messages[0]).toBe(previous?.messages[0])
  } finally {
    unsubscribe()
  }
  await refreshConversationReadPositions(queryClient, conversationId)
  expect(receiptReads).toBe(1)
})

test("preloads the unread Conversations first, then the latest, up to a limit", () => {
  const conversation = (id: string, unreadCount: number) => ({
    id,
    unreadCount,
    kind: "direct" as const,
    otherMemberProfileId: null,
    otherMemberName: null,
    preview: null,
    canSend: true,
    sentAt: new Date()
  })
  const inbox = ["a", "b", "c", "d", "e"].map((id) => conversation(id, 0))
  const unread = conversation("old but unread", 2)
  expect(likelyConversations([...inbox, unread]).map(({ id }) => id)).toEqual(["old but unread", "a", "b", "c", "d"])
})

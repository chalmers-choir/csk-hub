import {
  getConversation,
  getConversationReceipts,
  getConversationUnread,
  listConversations,
  searchMessageRecipients
} from "@csk-hub/api-client"
import {
  type InfiniteData,
  infiniteQueryOptions,
  type QueryClient,
  queryOptions,
  useQuery
} from "@tanstack/react-query"
import { BRIEFLY_FRESH } from "@/core/api-client/freshness"
import { type QueryData, read } from "@/core/api-client/result"
import { sessionQuery, sessionScope } from "@/core/auth/session"
import { prefetchTextReferences } from "@/features/references/queries"

/** Every Messaging read, so a Messaging change refreshes them together. */
export const conversationsQueryKey = ["conversations"] as const

const conversationDetailQueryKey = [...conversationsQueryKey, "conversation"] as const

export const inboxQuery = queryOptions({
  queryKey: [...conversationsQueryKey, "inbox"],
  staleTime: BRIEFLY_FRESH,
  queryFn: async ({ client, signal }) => {
    const scope = sessionScope(client.getQueryData(sessionQuery.queryKey))
    const { items } = await read(listConversations({ signal }))
    if (scope && !signal.aborted && scope === sessionScope(client.getQueryData(sessionQuery.queryKey)))
      prefetchTextReferences(
        client,
        scope,
        items.map(({ preview }) => preview)
      )
    return items.map((item) => ({ ...item, sentAt: new Date(item.sentAt) }))
  }
})

type InboxItem = QueryData<typeof inboxQuery>[number]

/** A Conversation as the inbox already loaded it: its name and kind. */
export function conversationFromInbox(queryClient: QueryClient, conversationId: string) {
  return queryClient.getQueryData(inboxQuery.queryKey)?.find(({ id }) => id === conversationId)
}

const LIKELY_CONVERSATIONS = 5

/** The Conversations a member will probably open next: the unread ones, then the latest. */
export function likelyConversations(inbox: InboxItem[]) {
  const unread = inbox.filter(({ unreadCount }) => unreadCount > 0)
  const read = inbox.filter(({ unreadCount }) => unreadCount === 0)
  return [...unread, ...read].slice(0, LIKELY_CONVERSATIONS)
}

/** The latest Messages before `before`, or the newest; with the Conversation and its read marker. */
async function conversationPage(client: QueryClient, conversationId: string, before: number | undefined) {
  const scope = sessionScope(client.getQueryData(sessionQuery.queryKey))
  const page = await read(getConversation({ path: { conversationId }, query: { before } }))
  if (scope && scope === sessionScope(client.getQueryData(sessionQuery.queryKey)))
    prefetchTextReferences(
      client,
      scope,
      page.messages.flatMap(({ text, original }) => [text, original?.snippet ?? null])
    )
  return {
    ...page,
    nextBeforeSequence: page.nextBeforeSequence ?? undefined,
    readToken: page.readToken ?? undefined,
    messages: page.messages.map((item) => ({ ...item, sentAt: new Date(item.sentAt) }))
  }
}

type ConversationPage = Awaited<ReturnType<typeof conversationPage>>

export type Conversation = ReturnType<typeof wholeConversation>

/** The loaded pages as one Conversation: its Messages oldest first, and the newest page's read marker. */
function wholeConversation({ pages: [newest, ...older] }: InfiniteData<ConversationPage>) {
  return { ...newest, messages: [...older.toReversed(), newest].flatMap((page) => page.messages) }
}

/**
 * The newest Messages, reaching back at least to `oldestKept` when it is given. The newest page
 * then still covers every Message it held before, however many arrived since.
 */
async function newestPage(client: QueryClient, conversationId: string, oldestKept: number | undefined) {
  let page = await conversationPage(client, conversationId, undefined)
  while (oldestKept !== undefined && page.nextBeforeSequence !== undefined && page.nextBeforeSequence > oldestKept) {
    const older = await conversationPage(client, conversationId, page.nextBeforeSequence)
    page = { ...page, nextBeforeSequence: older.nextBeforeSequence, messages: [...older.messages, ...page.messages] }
  }
  return page
}

/**
 * A Conversation, opened on its newest Messages, with older pages loaded above them on request.
 * Older pages are the "next" pages. A refetch walks them from the newest page down and fetches as
 * many pages as were loaded, so the newest page grows to cover what it held before: otherwise each
 * new Message would push the oldest loaded one back behind "Load older". The window has no gap and
 * no repeat, and never shrinks.
 */
export function conversationQuery(conversationId: string) {
  const queryKey = [...conversationDetailQueryKey, conversationId] as const
  return infiniteQueryOptions({
    queryKey,
    initialPageParam: undefined as number | undefined,
    queryFn: ({ client, pageParam }) => {
      if (pageParam !== undefined) return conversationPage(client, conversationId, pageParam)
      const loaded = client.getQueryData<InfiniteData<ConversationPage>>(queryKey)
      return newestPage(client, conversationId, loaded?.pages[0]?.messages[0]?.sequence)
    },
    getNextPageParam: (page) => page.nextBeforeSequence,
    select: wholeConversation
  })
}

type OpeningMember = { id: string; name: string; image?: string | null; associationStatus?: string | null }

/** Seed only a server-confirmed, newly created empty Conversation. The actual read refreshes immediately. */
export function seedEmptyConversation(
  client: QueryClient,
  conversationId: string,
  sender: OpeningMember,
  selected: OpeningMember[],
  name: string
) {
  const group = selected.length > 1
  const counterpart = group ? undefined : selected[0]
  const members = group
    ? [sender, ...selected]
        .map(({ id, name, image }) => ({ id, name, image: image ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    : []
  client.setQueryData<InfiniteData<ConversationPage>>(
    conversationQuery(conversationId).queryKey,
    (current) =>
      current ?? {
        pages: [
          {
            kind: group ? "group" : "direct",
            conversationId,
            otherMemberName: group ? name.trim() : (counterpart?.name ?? null),
            otherMemberIsFormer: counterpart?.associationStatus === "former",
            otherMemberProfileId: counterpart?.id ?? null,
            otherMemberImage: counterpart?.image ?? null,
            canSend: true,
            members,
            receipts: [],
            messages: [],
            hasOlder: false,
            nextBeforeSequence: undefined,
            newestSequence: 0,
            readToken: undefined
          }
        ],
        pageParams: [undefined]
      },
    { updatedAt: 0 }
  )
}

/** Clear formerly visible receipts before reopening a cached Conversation after opting out. */
export async function refreshConversationReceipts(client: QueryClient, sharing: boolean) {
  await client.cancelQueries({ queryKey: conversationDetailQueryKey })
  if (!sharing) {
    client.setQueriesData<InfiniteData<ConversationPage>>(
      { queryKey: conversationDetailQueryKey },
      (data) => data && { ...data, pages: data.pages.map((page) => ({ ...page, receipts: [] })) }
    )
  }
  void client.invalidateQueries({ queryKey: conversationDetailQueryKey })
}

type SharedRefresh = { again: boolean; promise: Promise<void> }
const sharedRefreshes = new WeakMap<QueryClient, Map<string, SharedRefresh>>()

/**
 * Runs `readLatest` until it settles, by returning true. Calls with the same key made meanwhile share the
 * run, and make it read once more when it is done, so that an older answer never replaces a newer one.
 */
function shareRefresh(client: QueryClient, key: string, readLatest: () => Promise<boolean>): Promise<void> {
  const running = sharedRefreshes.get(client) ?? new Map<string, SharedRefresh>()
  sharedRefreshes.set(client, running)
  const existing = running.get(key)
  if (existing) {
    existing.again = true
    return existing.promise
  }
  const refresh: SharedRefresh = { again: false, promise: Promise.resolve() }
  running.set(key, refresh)
  refresh.promise = (async () => {
    let settled: boolean
    do {
      refresh.again = false
      settled = await readLatest()
    } while (!settled || refresh.again)
  })().finally(() => running.delete(key))
  return refresh.promise
}

/** Updates who has read how far, without reading the loaded Messages again. */
export function refreshConversationReadPositions(client: QueryClient, conversationId: string): Promise<void> {
  return shareRefresh(client, `receipts-${conversationId}`, () => readLatestReceipts(client, conversationId))
}

/** False when the Conversation changed during the read, so the receipts may be older than its Messages. */
async function readLatestReceipts(client: QueryClient, conversationId: string): Promise<boolean> {
  const { queryKey } = conversationQuery(conversationId)
  const query = client.getQueryCache().find({ queryKey, exact: true })
  if (!query) return true
  const leaveStale = async () => {
    await client.invalidateQueries({ queryKey, exact: true, refetchType: "none" })
    return true
  }
  if (!query.isActive()) return leaveStale()

  const scope = sessionScope(client.getQueryData(sessionQuery.queryKey))
  // A fetch of the Messages brings receipts of its own, which would replace newer ones read meanwhile.
  if (query.state.fetchStatus !== "idle") await query.promise?.catch(() => undefined)
  const before = client.getQueryData<InfiniteData<ConversationPage>>(queryKey)
  if (!before?.pages[0]) return true
  const result = await read(getConversationReceipts({ path: { conversationId } })).catch(() => undefined)

  const replaced = client.getQueryCache().find({ queryKey, exact: true }) !== query
  const signedOut = sessionScope(client.getQueryData(sessionQuery.queryKey)) !== scope
  if (replaced || signedOut) return true
  if (!query.isActive()) return leaveStale()
  if (client.getQueryData(queryKey) !== before || query.state.fetchStatus !== "idle") return false

  const [newest, ...older] = before.pages
  // A failed read must not keep showing positions that are no longer shared.
  const receipts = result?.receipts ?? []
  client.setQueryData<InfiniteData<ConversationPage>>(queryKey, {
    ...before,
    pages: [{ ...newest, receipts }, ...older]
  })
  return true
}

/** Updates one Message's reactions, without reading the other loaded Messages again. */
export function refreshMessageReactions(client: QueryClient, conversationId: string, sequence: number): Promise<void> {
  return shareRefresh(client, `reactions-${conversationId}-${sequence}`, () =>
    readLatestReactions(client, conversationId, sequence)
  )
}

/** False when the Conversation was being fetched, which may bring older reactions. */
async function readLatestReactions(client: QueryClient, conversationId: string, sequence: number): Promise<boolean> {
  const { queryKey } = conversationQuery(conversationId)
  const query = client.getQueryCache().find({ queryKey, exact: true })
  if (!query) return true
  const readAll = async () => {
    await client.invalidateQueries({ queryKey, exact: true })
    return true
  }
  if (!query.isActive()) return readAll()

  const scope = sessionScope(client.getQueryData(sessionQuery.queryKey))
  if (query.state.fetchStatus !== "idle") await query.promise?.catch(() => undefined)
  const loaded = client.getQueryData<InfiniteData<ConversationPage>>(queryKey)
  if (!loaded?.pages.some(({ messages }) => messages.some((item) => item.sequence === sequence))) return true
  const result = await read(
    getConversation({ path: { conversationId }, query: { before: sequence + 1, limit: 1 } })
  ).catch(() => undefined)

  const replaced = client.getQueryCache().find({ queryKey, exact: true }) !== query
  const signedOut = sessionScope(client.getQueryData(sessionQuery.queryKey)) !== scope
  if (replaced || signedOut) return true
  if (query.state.fetchStatus !== "idle") return false
  const fresh = result?.messages.find((item) => item.sequence === sequence)
  if (!fresh) return readAll()

  client.setQueryData<InfiniteData<ConversationPage>>(
    queryKey,
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) => ({
          ...page,
          messages: page.messages.map((item) =>
            item.sequence === sequence ? { ...item, reactions: fresh.reactions } : item
          )
        }))
      }
  )
  return true
}

export const conversationUnreadQuery = queryOptions({
  queryKey: [...conversationsQueryKey, "unread"],
  staleTime: BRIEFLY_FRESH,
  queryFn: () => read(getConversationUnread())
})

/** Refreshes the inbox and unread badge without rereading an open Conversation. */
export function refreshConversationSummaries(client: QueryClient) {
  void client.invalidateQueries({ queryKey: inboxQuery.queryKey }, { cancelRefetch: false })
  void client.invalidateQueries({ queryKey: conversationUnreadQuery.queryKey }, { cancelRefetch: false })
}

/** Append a realtime Message without refetching the loaded history. */
export async function refreshConversationMessages(client: QueryClient, conversationId: string, sequence: number) {
  const { queryKey } = conversationQuery(conversationId)
  const query = client.getQueryCache().find({ queryKey })
  if (!query) return
  const data = client.getQueryData<InfiniteData<ConversationPage>>(queryKey)
  const newest = data?.pages[0]
  if (newest && newest.newestSequence >= sequence) return
  const refetch = () => client.invalidateQueries({ queryKey, exact: true })
  if (!query.isActive() || !data || !newest?.messages.length || query.state.fetchStatus !== "idle") return refetch()

  // Catch up across pages only if more than one page arrived since the cached newest Message.
  const fresh = await newestPage(client, conversationId, newest.newestSequence).catch(() => undefined)
  if (client.getQueryCache().find({ queryKey }) !== query) return
  const current = client.getQueryData<InfiniteData<ConversationPage>>(queryKey)
  if (current?.pages[0] && current.pages[0].newestSequence >= sequence) return
  // A concurrent refetch or load-older may have changed the window while the request was in flight.
  if (
    !fresh ||
    fresh.newestSequence < sequence ||
    fresh.canSend !== newest.canSend ||
    !fresh.messages.some(({ sequence }) => sequence === newest.newestSequence) ||
    current !== data ||
    query.state.fetchStatus !== "idle"
  ) {
    return refetch()
  }

  const firstSequence = newest.messages[0]?.sequence ?? 0
  const freshMessages = fresh.messages.filter(({ sequence }) => sequence >= firstSequence)
  const firstFreshSequence = freshMessages[0]?.sequence ?? Infinity
  client.setQueryData<InfiniteData<ConversationPage>>(queryKey, {
    ...data,
    pages: [
      {
        ...fresh,
        hasOlder: newest.hasOlder,
        nextBeforeSequence: newest.nextBeforeSequence,
        messages: [...newest.messages.filter(({ sequence }) => sequence < firstFreshSequence), ...freshMessages]
      },
      ...data.pages.slice(1)
    ]
  })
}

/** The caller's unread Conversations, for the navigation badge; undefined while loading. */
export function useConversationUnreadCount() {
  return useQuery(conversationUnreadQuery).data?.count
}

/** Members to message, by name or username. */
export function recipientSearchQuery(query: string) {
  return queryOptions({
    queryKey: ["message-recipients", query],
    queryFn: async ({ signal }) => (await read(searchMessageRecipients({ query: { query }, signal }))).items
  })
}

import { expect, test } from "bun:test"
import type { ActivityChange } from "@csk-hub/shared/core/realtime/events"
import { QueryClient, type QueryKey } from "@tanstack/react-query"
import {
  eventPageQuery,
  eventRegistrationsQuery,
  memberEventsQuery,
  upcomingEventsQuery
} from "@/features/events/queries"
import { tabId } from "@/core/realtime/tab"
import { discussionQuery } from "@/features/comments/queries"
import { conversationQuery, inboxQuery } from "@/features/messaging/queries"
import { newsFeedQuery, postUnreadQueryKey } from "@/features/posts/queries"
import { affectedReads } from "./realtime-reads"

const openEvent = "9d5c7a3e-0a51-4a0e-9b2b-4f7c8a2e1f10"
const otherEvent = "4b8f1a52-6a0d-4c9a-8a55-0b9d6a6f2c31"
const reads: Record<string, QueryKey> = {
  calendar: memberEventsQuery("upcoming").queryKey,
  upcoming: upcomingEventsQuery.queryKey,
  event: eventPageQuery(openEvent).queryKey,
  registrations: eventRegistrationsQuery(openEvent).queryKey,
  otherEvent: eventPageQuery(otherEvent).queryKey,
  inbox: inboxQuery.queryKey,
  conversation: conversationQuery("conversation").queryKey,
  discussion: discussionQuery({ kind: "events", parentId: openEvent }).queryKey,
  news: newsFeedQuery("").queryKey,
  newsCount: postUnreadQueryKey
}

/** The names of the reads that a change makes the app read again. */
async function readAgain(change: ActivityChange) {
  const client = new QueryClient()
  for (const queryKey of Object.values(reads)) client.setQueryData(queryKey, {})
  await Promise.all(affectedReads(change, client).map((queryKey) => client.invalidateQueries({ queryKey })))
  return Object.keys(reads).filter((name) => client.getQueryState(reads[name] ?? [])?.isInvalidated)
}

test("a sign-up refreshes its Event, and no list or other Event", async () => {
  expect(await readAgain({ kind: "events.registrations.changed", eventId: openEvent })).toEqual([
    "event",
    "registrations"
  ])
})

test("a changed Event refreshes the lists and its own reads, and no other Event", async () => {
  const all = ["calendar", "upcoming", "event", "registrations"]
  expect(await readAgain({ kind: "events.changed", eventId: openEvent })).toEqual(all)
  expect(await readAgain({ kind: "events.changed" })).toEqual([...all, "otherEvent", "discussion"])
})

test("a Comment or Reaction refreshes its discussion, and not the Event or any list", async () => {
  const discussion = { kind: "events", parentId: openEvent } as const
  expect(await readAgain({ kind: "discussion.changed", discussion })).toEqual(["discussion"])
  expect(await readAgain({ kind: "discussion.changed", discussion, sourceTab: openEvent })).toEqual(["discussion"])
})

test("a tab doesn't read a discussion again for its own change", async () => {
  const discussion = { kind: "events", parentId: openEvent } as const
  expect(await readAgain({ kind: "discussion.changed", discussion, sourceTab: tabId })).toEqual([])
})

test("reading a Post and reading a Message refresh only their own feature", async () => {
  expect(await readAgain({ kind: "posts.unread.changed" })).toEqual(["news", "newsCount"])
  expect(await readAgain({ kind: "unread.changed" })).toEqual(["inbox", "conversation"])
})

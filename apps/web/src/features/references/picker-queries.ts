import { listLatestPosts, listNewsFeed, listUpcomingEvents } from "@csk-hub/api-client"
import { infiniteQueryOptions } from "@tanstack/react-query"
import { activeContentLocale } from "@/core/i18n/locale-cookie"
import { read } from "@/core/api-client/result"

import type { PageCandidate } from "./reference-input"

type Cursor = { when: "upcoming" | "recent"; value?: string } | { when: "posts"; value?: string }
type CandidatePage = { items: PageCandidate[]; next: Cursor | null }

const PAGE_SIZE = 20

export function pageCandidatesQuery(
  kind: "events" | "posts",
  session: string | null | undefined,
  scope: "personal" | "all"
) {
  const locale = activeContentLocale()
  return infiniteQueryOptions({
    queryKey: [kind, "reference-candidates", session, scope, ...(kind === "posts" ? [locale] : [])],
    enabled: !!session,
    staleTime: 15_000,
    initialPageParam: null as Cursor | null,
    getNextPageParam: (page: CandidatePage) => page.next ?? undefined,
    queryFn: async ({ signal, pageParam }): Promise<CandidatePage> => {
      if (kind === "events") {
        const when = pageParam?.when === "recent" ? "recent" : "upcoming"
        const page = await read(
          listUpcomingEvents({
            query: { when, cursor: pageParam?.value, limit: PAGE_SIZE, scope },
            signal
          })
        )
        return {
          items: page.items.map(({ id, title, startsAt }) => ({ id, name: title, date: startsAt })),
          next: page.nextCursor ? { when, value: page.nextCursor } : when === "upcoming" ? { when: "recent" } : null
        }
      }

      const brief = ({ id, title, publishedAt }: { id: string; title: string; publishedAt: string }) => ({
        id,
        name: title,
        date: publishedAt
      })
      if (scope === "personal" && !pageParam) {
        const page = await read(listLatestPosts({ query: { limit: PAGE_SIZE, locale }, signal }))
        return {
          items: page.items.map(brief),
          next: page.items.length === PAGE_SIZE ? { when: "posts" } : null
        }
      }
      if (scope === "all") {
        const page = await read(
          listNewsFeed({ query: { cursor: pageParam?.value, limit: PAGE_SIZE, scope, locale }, signal })
        )
        return {
          items: page.items.map(brief),
          next: page.nextCursor ? { when: "posts", value: page.nextCursor } : null
        }
      }

      // The personal feed is unread first. The chronological first page is cheap; only an explicit
      // search or a request for older Posts needs to reconcile the rest in chronological order.
      const items: PageCandidate[] = []
      let cursor: string | undefined
      do {
        const page = await read(listNewsFeed({ query: { cursor, limit: 100, scope, locale }, signal }))
        items.push(...page.items.map(brief))
        cursor = page.nextCursor ?? undefined
      } while (cursor)
      return { items, next: null }
    }
  })
}

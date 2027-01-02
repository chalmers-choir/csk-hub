import { listNewsFeed, listUpcomingEvents } from "@csk-hub/api-client"
import { queryOptions } from "@tanstack/react-query"
import { read } from "@/core/api-client/result"

export type PageCandidate = { id: string; name: string; date: string }

export function pageCandidatesQuery(
  kind: "events" | "posts",
  session: string | null | undefined,
  scope: "personal" | "all"
) {
  return queryOptions({
    queryKey: [kind, "reference-candidates", session, scope],
    enabled: !!session,
    staleTime: 15_000,
    queryFn: async ({ signal }): Promise<PageCandidate[]> => {
      if (kind === "events") {
        async function period(when: "upcoming" | "recent") {
          const items: PageCandidate[] = []
          let cursor: string | undefined
          do {
            const page = await read(listUpcomingEvents({ query: { when, cursor, limit: 100, scope }, signal }))
            items.push(...page.items.map(({ id, title, startsAt }) => ({ id, name: title, date: startsAt })))
            cursor = page.nextCursor ?? undefined
          } while (cursor)
          return items
        }
        const [upcoming, past] = await Promise.all([period("upcoming"), period("recent")])
        return [...upcoming, ...past]
      }
      const items: PageCandidate[] = []
      let cursor: string | undefined
      do {
        const page = await read(listNewsFeed({ query: { cursor, limit: 100, scope }, signal }))
        items.push(...page.items.map(({ id, title, publishedAt }) => ({ id, name: title, date: publishedAt })))
        cursor = page.nextCursor ?? undefined
      } while (cursor)
      // In a personal feed unread Posts precede read Posts, irrespective of publication date.
      return items.sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
    }
  })
}

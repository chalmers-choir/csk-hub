import { defaultLocale, type Locale } from "@csk-hub/shared/core/i18n/locales"
import { and, desc, isNotNull, type SQL, sql } from "drizzle-orm"
import { z } from "zod"
import { post } from "@/core/db/schema/posts"
import { getPostReadScope, POST_READ, type PostAccess, publishedPostAudience, publishedPostVisibility } from "./access"
import { type NewsFeedEntry, publishedPostColumns, publishedReadModels, selectPublishedCandidates } from "./published"
import { unreadBy } from "./unread/predicate"

export const NEWS_FEED_PAGE_SIZE = 20

/** Where a feed page starts: just after this Post in feed order. */
export type NewsFeedCursor = { publishedAt: string; id: string; unread: boolean; asOf: string }

const cursorSchema = z.tuple([
  z.iso.datetime({ precision: 6 }),
  z.uuid(),
  z.boolean(),
  z.iso.datetime({ precision: 6 })
])

/** Null when the value is not a cursor this module issued. */
export function decodeNewsFeedCursor(value: string): NewsFeedCursor | null {
  try {
    const parsed = cursorSchema.safeParse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")))
    if (!parsed.success) return null
    const [publishedAt, id, unread, asOf] = parsed.data
    return { publishedAt, id, unread, asOf }
  } catch {
    return null
  }
}

function encodeNewsFeedCursor({ publishedAt, id, unread, asOf }: NewsFeedCursor) {
  return Buffer.from(JSON.stringify([publishedAt, id, unread, asOf])).toString("base64url")
}

/**
 * One page of the Posts this reader can see, unread first in the personal feed, then newest first
 * within each group, and no drafts; with `query`, only
 * those whose title or body match it. Visibility is filtered in SQL, before the limit, so Posts
 * the reader cannot see take up no room on a page.
 */
export async function listNewsFeed(
  { database, withAccess }: PostAccess,
  {
    query,
    after,
    limit = NEWS_FEED_PAGE_SIZE,
    scope = "personal",
    locale = defaultLocale
  }: { query?: string; after?: NewsFeedCursor | null; limit?: number; scope?: "personal" | "all"; locale?: Locale } = {}
): Promise<{
  entries: (NewsFeedEntry & { unread: boolean })[]
  pinnedItems: (NewsFeedEntry & { unread: boolean })[]
  nextCursor: string | null
}> {
  const filters: SQL[] = []
  if (query) {
    // Each language branch matches the indexed vector directly; EXISTS keeps Posts unique before paging.
    filters.push(sql`exists (select 1 from post_content search where search.post_id = ${post.id} and (
      (search.locale = 'sv' and search.search_vector @@ websearch_to_tsquery('swedish', ${query})) or
      (search.locale = 'en' and search.search_vector @@ websearch_to_tsquery('english', ${query})) or
      (search.locale = 'de' and search.search_vector @@ websearch_to_tsquery('german', ${query}))
    ))`)
  }
  // Microseconds, not a JavaScript Date, so Posts published within one millisecond keep their order.
  const cursor = sql<string>`to_char(${post.publishedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
  return withAccess(
    async (access, tx) => {
      const { actor, relationships } = await getPostReadScope(tx, access)
      if (scope === "all") access.requirePermission({ action: "admin.access" })
      const reader = scope === "all" ? actor : { ...actor, isAdmin: false }
      // Freeze unread classification for the lifetime of a personal pagination chain. A read made
      // between pages cannot move a row across the cursor. Invalidating the feed starts fresh at page one.
      const instant = scope === "personal" && after ? sql`${after.asOf}::timestamptz` : sql`now()`
      const asOf = sql<string>`to_char(${instant} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
      const unread = sql<boolean>`coalesce(${and(publishedPostAudience(tx, actor, relationships), unreadBy(tx, actor.userId, instant))}, false)`
      // Pinned Posts do not change ordinary paging: changing a pin cannot move the pagination cursor.
      // They are a separate first-page section, only for the audience: extra readers find the Post in the ordinary feed.
      const pinned =
        scope === "personal" && !after
          ? await selectPublishedCandidates(
              tx,
              { ...publishedPostColumns, cursor, unread, asOf },
              and(publishedPostAudience(tx, actor, relationships), isNotNull(post.pinnedAt), ...filters),
              locale
            ).orderBy(desc(post.publishedAt), desc(post.id))
          : []
      if (after) {
        const chronological = sql`(${post.publishedAt}, ${post.id}) < (${after.publishedAt}::timestamptz, ${after.id}::uuid)`
        filters.push(
          scope === "all"
            ? chronological
            : sql`(${unread}, ${post.publishedAt}, ${post.id}) < (${after.unread}::boolean, ${after.publishedAt}::timestamptz, ${after.id}::uuid)`
        )
      }
      const rows = await selectPublishedCandidates(
        tx,
        { ...publishedPostColumns, cursor, unread, asOf },
        and(publishedPostVisibility(tx, reader, relationships), ...filters),
        locale
      )
        // The id breaks ties, so a Post never shows twice or goes missing across pages.
        .orderBy(...(scope === "personal" ? [desc(unread)] : []), desc(post.publishedAt), desc(post.id))
        // One row past the page tells whether there is more, without counting the table.
        .limit(limit + 1)
      const page = rows.slice(0, limit)
      const last = page.at(-1)
      const readable = await publishedReadModels([...pinned, ...page], tx, access, relationships)
      const entries = new Map(readable.map(({ cursor: _cursor, asOf: _asOf, ...entry }) => [entry.id, entry]))
      const entriesOf = (posts: { id: string }[]) => posts.flatMap(({ id }) => entries.get(id) ?? [])
      return {
        entries: entriesOf(page),
        pinnedItems: entriesOf(pinned),
        nextCursor:
          rows.length > limit && last
            ? encodeNewsFeedCursor({ publishedAt: last.cursor, id: last.id, unread: last.unread, asOf: last.asOf })
            : null
      }
    },
    database,
    POST_READ
  )
}

/** The newest visible Posts for the home overview, without their bodies. */
export async function listLatestPosts(
  { database, withAccess }: PostAccess,
  count: number,
  unreadOnly = false,
  locale: Locale = defaultLocale
): Promise<Omit<NewsFeedEntry, "body" | "targets">[]> {
  return withAccess(
    async (access, tx) => {
      const { actor, relationships } = await getPostReadScope(tx, access)
      const { body: _body, ...columns } = publishedPostColumns
      const rows = await selectPublishedCandidates(
        tx,
        columns,
        unreadOnly
          ? and(publishedPostAudience(tx, actor, relationships), unreadBy(tx, actor.userId))
          : publishedPostVisibility(tx, { ...actor, isAdmin: false }, relationships),
        locale
      )
        .orderBy(desc(post.publishedAt), desc(post.id))
        .limit(count)
      const visible = await publishedReadModels(rows, tx, access, relationships)
      return visible.map(({ targets: _targets, ...row }) => row)
    },
    database,
    POST_READ
  )
}

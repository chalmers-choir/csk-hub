import { and, eq, lte, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { post, postRead } from "@/core/db/schema/posts"
import { queueActivity } from "@/core/realtime/outbox"
import { getPostAuthorizationFacts } from "@/features/org-structure"
import { publishedPostAudience } from "../access"
import { isPostId } from "../post-id"

import { notReadBy, recentOrScheduled, unreadBy } from "./predicate"

function findReader(tx: Transaction, userId: string) {
  return tx.select({ banned: user.banned }).from(user).where(eq(user.id, userId))
}

/** Trusted server User ID only. Read permission facts and unread data from the same snapshot. */
async function withReader<T>(
  database: Database,
  userId: string,
  empty: NoInfer<T>,
  work: (tx: Transaction, addressed: ReturnType<typeof publishedPostAudience>) => Promise<T>
): Promise<T> {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`)
    const [reader] = await findReader(tx, userId)
    if (!reader || reader.banned) return empty
    const relationships = await getPostAuthorizationFacts(tx, userId)
    return work(tx, publishedPostAudience(tx, { userId, isAdmin: false }, relationships))
  })
}

/**
 * How many Posts the User hasn't read, and when that next changes by itself: when a scheduled Post is published or an
 * unread one turns 30 days old. Only Posts that are for the User count: one they merely may read is never unread.
 */
export async function getUnreadState(database: Database, userId: string) {
  return withReader(database, userId, { count: 0, nextChangeAt: null }, async (tx, addressed) => {
    const published = lte(post.publishedAt, sql`now()`)
    const [row] = await tx
      .select({
        count: sql<number>`count(*) filter (where ${published})`.mapWith(Number),
        nextChangeAt:
          sql<Date | null>`min(case when ${published} then ${post.publishedAt} + interval '30 days' else ${post.publishedAt} end)`.mapWith(
            post.publishedAt
          )
      })
      .from(post)
      .where(and(addressed, recentOrScheduled(), notReadBy(tx, userId)))
    return row
  })
}

export async function listUnreadPostIds(database: Database, userId: string): Promise<Set<string>> {
  return withReader(database, userId, new Set<string>(), async (tx, addressed) => {
    const rows = await tx
      .select({ id: post.id })
      .from(post)
      .where(and(addressed, unreadBy(tx, userId)))
    return new Set(rows.map((row) => row.id))
  })
}

/** Inserts nothing for missing, recalled, discarded or forbidden Posts, or those for others. Existing markers survive edits. */
export async function markPostRead(
  database: Database,
  { userId, postId }: { userId: string; postId: string }
): Promise<boolean> {
  if (!isPostId(postId)) return false
  return database.transaction(async (tx) => {
    const [reader] = await findReader(tx, userId)
    if (!reader || reader.banned) return false
    const relationships = await getPostAuthorizationFacts(tx, userId)
    const addressed = publishedPostAudience(tx, { userId, isAdmin: false }, relationships)
    const [readable] = await tx
      .select({ id: post.id })
      .from(post)
      .where(and(eq(post.id, postId), addressed))
    if (!readable) return false
    const inserted = await tx
      .insert(postRead)
      .values({ userId, postId })
      .onConflictDoNothing()
      .returning({ postId: postRead.postId })
    if (inserted.length) await queueActivity(tx, [userId], { kind: "posts.unread.changed" })
    return inserted.length > 0
  })
}

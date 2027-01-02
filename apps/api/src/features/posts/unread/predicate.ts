import { and, eq, gt, lte, notExists, type SQL, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { post, postRead } from "@/core/db/schema/posts"

const UNREAD_HORIZON_DAYS = 30

/** Published within the last 30 days, or scheduled for later. */
export function recentOrScheduled(instant = sql`now()`) {
  return gt(post.publishedAt, sql`${instant} - make_interval(days => ${UNREAD_HORIZON_DAYS})`)
}

export function notReadBy(database: Database, userId: string, at?: SQL) {
  return notExists(
    database
      .select({ postId: postRead.postId })
      .from(postRead)
      .where(and(eq(postRead.userId, userId), eq(postRead.postId, post.id), at ? lte(postRead.readAt, at) : undefined))
  )
}

export function unreadBy(database: Database, userId: string, at?: SQL) {
  return and(recentOrScheduled(at), lte(post.publishedAt, at ?? sql`now()`), notReadBy(database, userId, at))
}

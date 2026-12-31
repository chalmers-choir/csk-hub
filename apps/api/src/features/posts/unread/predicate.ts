import { and, eq, gt, lte, notExists, type SQL, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { post, postRead } from "@/core/db/schema/posts"

const UNREAD_HORIZON_DAYS = 30

export function unreadBy(database: Database, userId: string, at?: SQL) {
  const instant = at ?? sql`now()`
  return and(
    gt(post.publishedAt, sql`${instant} - make_interval(days => ${UNREAD_HORIZON_DAYS})`),
    lte(post.publishedAt, instant),
    notExists(
      database
        .select({ postId: postRead.postId })
        .from(postRead)
        .where(
          and(eq(postRead.userId, userId), eq(postRead.postId, post.id), at ? lte(postRead.readAt, at) : undefined)
        )
    )
  )
}

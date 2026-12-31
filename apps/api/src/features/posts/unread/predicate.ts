import { and, eq, gt, lte, notExists, sql } from "drizzle-orm"
import type { Database } from "@/core/db"
import { post, postRead } from "@/core/db/schema/posts"

const UNREAD_HORIZON_DAYS = 30

export function unreadBy(database: Database, userId: string) {
  return and(
    gt(post.publishedAt, sql`now() - make_interval(days => ${UNREAD_HORIZON_DAYS})`),
    lte(post.publishedAt, sql`now()`),
    notExists(
      database
        .select({ postId: postRead.postId })
        .from(postRead)
        .where(and(eq(postRead.userId, userId), eq(postRead.postId, post.id)))
    )
  )
}

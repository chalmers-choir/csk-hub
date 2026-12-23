import { hasAdminRole } from "@csk-hub/shared/shared/roles"
import { and, count, eq, gt, lte, notExists, sql } from "drizzle-orm"
import type { Database, Transaction } from "@/core/db"
import { user } from "@/core/db/schema/auth"
import { post, postRead } from "@/core/db/schema/posts"
import { queueActivity } from "@/core/realtime/outbox"
import { lockCurrentGroupAuthorizationFacts } from "@/features/org-structure"
import { listVoiceCapabilities } from "@/features/voice"
import { getPostReadRelationships, publishedPostVisibility } from "../access"
import { isPostId } from "../service"

const UNREAD_HORIZON_DAYS = 30

function findReader(tx: Transaction, userId: string) {
  return tx.select({ role: user.role, banned: user.banned }).from(user).where(eq(user.id, userId))
}

/** Trusted server User ID only. Read permission facts and unread data from the same snapshot. */
async function withReader<T>(
  database: Database,
  userId: string,
  empty: T,
  work: (tx: Transaction, visible: ReturnType<typeof publishedPostVisibility>) => Promise<T>
): Promise<T> {
  return database.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY`)
    const [reader] = await findReader(tx, userId)
    if (!reader || reader.banned) return empty
    const relationships = await getPostReadRelationships(tx, userId)
    return work(tx, publishedPostVisibility(tx, { userId, isAdmin: hasAdminRole(reader.role) }, relationships))
  })
}

function unreadBy(database: Database, userId: string) {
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

/** Visible unread announcements only. */
export async function countUnreadPosts(database: Database, userId: string): Promise<number> {
  return withReader(database, userId, 0, async (tx, visible) => {
    const [row] = await tx
      .select({ unread: count() })
      .from(post)
      .where(and(visible, unreadBy(tx, userId)))
    return row?.unread ?? 0
  })
}

export async function listUnreadPostIds(database: Database, userId: string): Promise<Set<string>> {
  return withReader(database, userId, new Set<string>(), async (tx, visible) => {
    const rows = await tx
      .select({ id: post.id })
      .from(post)
      .where(and(visible, unreadBy(tx, userId)))
    return new Set(rows.map((row) => row.id))
  })
}

/** Inserts nothing for missing, recalled, discarded or forbidden Posts. Existing markers survive edits. */
export async function markPostRead(
  database: Database,
  { userId, postId }: { userId: string; postId: string }
): Promise<boolean> {
  if (!isPostId(postId)) return false
  return database.transaction(async (tx) => {
    const [reader] = await findReader(tx, userId).for("share")
    if (!reader || reader.banned) return false
    const relationships = await lockCurrentGroupAuthorizationFacts(tx, { userId: userId, selectedGroupIds: [] })
    const visible = publishedPostVisibility(
      tx,
      { userId, isAdmin: hasAdminRole(reader.role) },
      {
        ...relationships,
        voiceCapabilities: await listVoiceCapabilities(tx, userId)
      }
    )
    const matches = and(eq(post.id, postId), visible)
    const [locked] = await tx.select({ id: post.id }).from(post).where(matches).for("share")
    if (!locked) return false
    // The second statement sees audience changes committed before the Post lock was acquired.
    const [readable] = await tx.select({ id: post.id }).from(post).where(matches)
    if (!readable) return false
    const inserted = await tx
      .insert(postRead)
      .values({ userId, postId })
      .onConflictDoNothing()
      .returning({ postId: postRead.postId })
    if (inserted.length) await queueActivity(tx, [userId], { kind: "unread.changed" })
    return inserted.length > 0
  })
}

/** Next visible publication/expiry, without leaking the existence of restricted Posts. */
export async function nextUnreadPostChangeAt(database: Database, userId: string): Promise<number | null> {
  return withReader<number | null>(database, userId, null, async (tx, visible) => {
    const [row] = await tx
      .select({
        at: sql<
          string | null
        >`min(case when ${post.publishedAt} > now() then ${post.publishedAt} else ${post.publishedAt} + interval '30 days' end)`
      })
      .from(post)
      .where(
        and(
          visible,
          gt(post.publishedAt, sql`now() - interval '30 days'`),
          notExists(
            tx
              .select({ id: postRead.postId })
              .from(postRead)
              .where(and(eq(postRead.postId, post.id), eq(postRead.userId, userId)))
          )
        )
      )
    return row?.at ? new Date(row.at).getTime() : null
  })
}

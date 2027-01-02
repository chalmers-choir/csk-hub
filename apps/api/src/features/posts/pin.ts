import { defaultLocale, type Locale } from "@csk-hub/shared/core/i18n/locales"
import { getErrorCode } from "@csk-hub/shared/shared/errors"
import { and, asc, eq, exists, isNotNull, sql } from "drizzle-orm"
import { AUTHORIZATION_DENIED } from "@/core/authz"
import { postPinScope } from "@/core/authz/post-policies"
import { post, postContent, postTarget, postTargetColumns } from "@/core/db/schema/posts"
import { logger } from "@/core/logging"
import { getPostScope, type PostAccess } from "./access"
import { isPostId } from "./post-id"
import { queuePostRefresh } from "./refresh"

export type PinCandidate = { postId: string; title: string; pinnedAt: string }
type PinResult =
  | { status: "success" | "unauthorized" | "unavailable" | "failed" }
  | { status: "limit"; replacement: PinCandidate | null }

export async function setPostPin(
  { database, withAccess }: PostAccess,
  postId: string,
  {
    pinned,
    replacement,
    locale = defaultLocale
  }: { pinned: boolean; replacement?: Omit<PinCandidate, "title">; locale?: Locale }
): Promise<PinResult> {
  if (!isPostId(postId)) return { status: "unavailable" }
  try {
    const result = await withAccess(async (access, tx): Promise<PinResult> => {
      // Lock the relevant relationship facts before the Post, as in ordinary writes.
      const readTargets = (id: string) => tx.select(postTargetColumns).from(postTarget).where(eq(postTarget.postId, id))
      const observed = await readTargets(postId)
      const { relationships } = await getPostScope(tx, access, {
        publisherGroupId: null,
        targets: observed
      })
      // Pin operations serialize before any Post lock, since a confirmed replacement locks two Posts.
      // Other writes can only release slots, while holding the affected Post lock.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('csk-hub:post-pins', 0))`)
      const [resource] = await tx.select().from(post).where(eq(post.id, postId)).for("update")
      if (!resource || resource.status !== "Published") return { status: "unavailable" }
      const targets = await readTargets(postId)
      const context = { post: resource, relationships, targets }
      if (!access.can({ action: "post.read", context })) return { status: "unavailable" }
      access.requirePermission({ action: "post.pin", context })
      const scope = postPinScope(context)
      if (!scope) return { status: "unauthorized" }
      if (Boolean(resource.pinnedAt) === pinned) return { status: "success" }

      if (pinned) {
        const choirTargets = tx
          .select({ id: postTarget.id })
          .from(postTarget)
          .where(and(eq(postTarget.postId, post.id), eq(postTarget.groupId, scope)))
        const occupied = await tx
          .select()
          .from(post)
          .where(
            and(
              eq(post.status, "Published"),
              isNotNull(post.pinnedAt),
              scope === "csk" ? post.audienceAll : exists(choirTargets)
            )
          )
          .orderBy(asc(post.pinnedAt), asc(post.id))
          .for("update")
        if (occupied.length >= (scope === "csk" ? 2 : 1)) {
          const oldest = occupied[0]
          if (!oldest?.pinnedAt) return { status: "failed" }
          const oldestTargets = await readTargets(oldest.id)
          const oldestContext = { post: oldest, relationships, targets: oldestTargets }
          // A capacity conflict must never disclose a title the actor could not otherwise see.
          if (
            !access.can({ action: "post.read", context: oldestContext }) ||
            !access.can({ action: "post.pin", context: oldestContext })
          )
            return { status: "limit", replacement: null }

          const variants = await tx
            .select({ locale: postContent.locale, title: postContent.title })
            .from(postContent)
            .where(eq(postContent.postId, oldest.id))
          const title =
            variants.find((entry) => entry.locale === locale)?.title ??
            variants.find((entry) => entry.locale === oldest.originalLocale)?.title
          if (!title) return { status: "failed" }
          const candidate = { postId: oldest.id, title, pinnedAt: oldest.pinnedAt.toISOString() }
          if (replacement?.postId !== candidate.postId || replacement.pinnedAt !== candidate.pinnedAt)
            return { status: "limit", replacement: candidate }
          await tx.update(post).set({ pinnedAt: null }).where(eq(post.id, oldest.id))
          await queuePostRefresh(tx, { post: oldest, targets: oldestTargets })
        }
      }

      await tx
        .update(post)
        .set({ pinnedAt: pinned ? sql`now()` : null })
        .where(eq(post.id, postId))
      await queuePostRefresh(tx, { post: resource, targets })
      return { status: "success" }
    }, database)
    if (result.status === "success") logger.info(pinned ? "post.pinned" : "post.unpinned", { postId })
    return result
  } catch (error) {
    if (getErrorCode(error) === AUTHORIZATION_DENIED) return { status: "unauthorized" }
    logger.error("news.post.pin-failed", { postId, err: error })
    return { status: "failed" }
  }
}

import { getErrorCode, getErrorStatus } from "@csk-hub/shared/shared/errors"
import { eq } from "drizzle-orm"
import { AUTHORIZATION_DENIED, type PermissionRequest } from "@/core/authz"
import type { PermissionContext } from "@/core/authz/model"
import { inPostAudience } from "@/core/authz/post-audience"
import type { Database } from "@/core/db"
import { post, postRead, postTarget, postTargetColumns } from "@/core/db/schema/posts"
import { logger } from "@/core/logging"
import { getPostScope, type PostAccess } from "../access"
import * as lifecycle from "../lifecycle"
import { isPostId } from "../post-id"

/** Whose unpublished Posts a recalled Post went back to: the actor's own, another author's, or its Group's. */
export type UnpublishedTo = "own" | "author" | "group"

export type PostWriteResult<Success extends object = object> =
  | ({ status: "success"; postId: string; revision: number } & Success)
  | { status: "unauthorized" }
  | { status: "failed" }
  | { status: "unavailable" }
  | { status: "conflict" }

type PostAction = "post.create" | "post.update" | "post.publish" | "post.unpublish" | "post.discard"

const LOGGED_EVENTS: Record<PostAction, string> = {
  "post.create": "post.created",
  "post.update": "post.updated",
  "post.publish": "post.published",
  "post.unpublish": "post.unpublished",
  "post.discard": "post.discarded"
}

/** Alerts match on these names. */
const FAILURE_EVENTS: Record<PostAction, string> = {
  "post.create": "news.post.save-failed",
  "post.update": "news.post.save-failed",
  "post.publish": "news.post.save-failed",
  "post.unpublish": "news.post.unpublish-failed",
  "post.discard": "news.post.discard-failed"
}

type Write<Saved> = {
  action: PostAction
  /** The Post to change, at the revision the actor saw. Left out when creating one. */
  existing?: { postId: string; revision: number }
  /** The new content and address, when the write has any. */
  content?: lifecycle.PostContent
  /** Whether the Post is published by this write. */
  publishing?: boolean
  save: (tx: Database, actorId: string) => Promise<Saved | null>
}

/** Locks what the write depends on, checks that the actor may make it, and saves unless the Post has changed since. */
async function writePost<Saved extends { id: string }>(
  { database, withAccess }: PostAccess,
  { action, existing, content, publishing = false, save }: Write<Saved>
): Promise<PostWriteResult<Omit<Saved, "id">>> {
  let actorId: string | undefined
  try {
    const result = await withAccess(async (access, tx) => {
      const { actor, relationships } = await getPostScope(tx, access, content)
      actorId = actor.userId
      if (existing && !isPostId(existing.postId)) return { status: "unavailable" as const }

      const { resource, targets } = existing ? await lockPost(tx, existing.postId) : { resource: null, targets: [] }
      const context = { post: resource, relationships, targets }

      // Before anything about the Post is revealed, such as that it has changed.
      access.requirePermission(mayTouch(action, context))
      if (existing && resource?.revision !== existing.revision) return { status: "conflict" as const }

      if (content) {
        // An older editor cannot silently drop the extra readers on a text edit.
        if (resource?.audienceMembership && !content.audienceMembership) return { status: "unauthorized" as const }
        if (resource?.visibility && !content.visibility) return { status: "unauthorized" as const }
        if (content.voiceCapabilityTargetsSupported === false && targets.some(({ voiceCapability }) => voiceCapability))
          return { status: "unauthorized" as const }
        const { publisherGroupId, audienceAll, includeFormer, targets: proposedTargets } = content
        const proposed = {
          audienceMembership: content.audienceMembership,
          publisherGroupId,
          audienceAll,
          includeFormer,
          targets: proposedTargets
        }
        access.requirePermission({ action: "post.address", context: { ...context, proposed, publishing } })
        if (action === "post.publish" && resource) {
          access.requirePermission({ action, context: { ...context, post: { ...resource, publisherGroupId } } })
        }
      }

      const saved = await save(tx, actor.userId)
      if (!saved) return { status: "unavailable" as const }

      // A publisher has already read what they wrote. Mark only their own audience membership,
      // in the same transaction so neither the refresh nor a concurrent count sees it as unread.
      if (publishing && content && inPostAudience(actor, { post: content, targets: content.targets }, relationships)) {
        await tx.insert(postRead).values({ userId: actor.userId, postId: saved.id }).onConflictDoNothing()
      }

      const { id, ...rest } = saved
      return { status: "success" as const, postId: id, revision: resource ? resource.revision + 1 : 0, ...rest }
    }, database)

    if (result.status === "success") {
      logger.info(LOGGED_EVENTS[publishing ? "post.publish" : action], { postId: result.postId, actorId })
    }
    return result
  } catch (error) {
    if (getErrorCode(error) === AUTHORIZATION_DENIED) return { status: "unauthorized" }

    logger.error(FAILURE_EVENTS[action], {
      postId: existing?.postId ?? null,
      actorId,
      errorCode: getErrorCode(error),
      status: getErrorStatus(error),
      err: error
    })
    return { status: "failed" }
  }
}

async function lockPost(tx: Database, postId: string) {
  const [resource = null] = await tx.select().from(post).where(eq(post.id, postId)).for("update")
  const targets = await tx
    .select({
      ...postTargetColumns
    })
    .from(postTarget)
    .where(eq(postTarget.postId, postId))
  return { resource, targets }
}

/** Publishing a Draft starts as an edit of it. Whether it may be published depends on its new address. */
function mayTouch(action: PostAction, context: PermissionContext["post.update"]): PermissionRequest {
  if (action === "post.create") return { action }
  return { action: action === "post.publish" ? "post.update" : action, context }
}

type NewContent = { content: lifecycle.PostContent }
type Existing = { postId: string; revision: number }

export async function createPostCommand(access: PostAccess, { content, publish }: NewContent & { publish: boolean }) {
  return writePost(access, {
    action: "post.create",
    content,
    publishing: publish,
    save: (tx, authorId) => lifecycle.createPost(tx, { authorId, content, publish })
  })
}

export async function saveDraftCommand(
  access: PostAccess,
  { content, publish, ...existing }: Existing & NewContent & { publish: boolean }
) {
  return writePost(access, {
    action: publish ? "post.publish" : "post.update",
    existing,
    content,
    publishing: publish,
    save: (tx, authorId) => lifecycle.saveDraft(tx, { postId: existing.postId, authorId, content, publish })
  })
}

export async function editPublishedPostCommand(access: PostAccess, { content, ...existing }: Existing & NewContent) {
  return writePost(access, {
    action: "post.update",
    existing,
    content,
    save: (tx, actorId) => lifecycle.editPublishedPost(tx, { postId: existing.postId, actorId, content })
  })
}

export async function unpublishPostCommand(access: PostAccess, existing: Existing) {
  return writePost(access, {
    action: "post.unpublish",
    existing,
    save: async (tx, actorId) => {
      const recalled = await lifecycle.unpublishPost(tx, existing.postId)
      return recalled && { id: existing.postId, unpublishedTo: unpublishedTo(recalled, actorId) }
    }
  })
}

function unpublishedTo(
  recalled: { authorId: string | null; publisherGroupId: string | null },
  actorId: string
): UnpublishedTo {
  if (recalled.publisherGroupId) return "group"
  return recalled.authorId === actorId ? "own" : "author"
}

export async function discardDraftCommand(access: PostAccess, existing: Existing) {
  return writePost(access, {
    action: "post.discard",
    existing,
    save: async (tx, authorId) => {
      const discarded = await lifecycle.discardDraft(tx, { postId: existing.postId, authorId })
      return discarded ? { id: existing.postId } : null
    }
  })
}

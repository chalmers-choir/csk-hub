import { getErrorCode, getErrorStatus } from "@csk-hub/shared/shared/errors"
import { eq } from "drizzle-orm"
import { AUTHORIZATION_DENIED, type PermissionRequest } from "@/core/authz"
import type { Database } from "@/core/db"
import { post, postTarget } from "@/core/db/schema/posts"
import { logger } from "@/core/logging"
import { getPostScope, type PostAccess } from "../access"
import * as lifecycle from "../lifecycle"
import { isPostId } from "../service"

/** Whose unpublished Posts a recalled Post went back to: the actor's own, another author's, or its Group's. */
export type UnpublishedTo = "own" | "author" | "group"

export type PostWriteResult<Success extends object = object> =
  | ({ status: "success"; postId: string; revision: number } & Success)
  | { status: "unauthorized" }
  | { status: "failed" }
  | { status: "unavailable" }
  | { status: "conflict" }

const loggedEvents = {
  "post.create": "post.created",
  "post.update": "post.updated",
  "post.publish": "post.published",
  "post.unpublish": "post.unpublished",
  "post.discard": "post.discarded"
} as const

type PostAction = "post.create" | "post.update" | "post.publish" | "post.unpublish" | "post.discard"

async function writePost<Saved extends { id: string }>(
  action: PostAction,
  postId: string | null,
  revision: number | undefined,
  content: lifecycle.PostContent | undefined,
  publishing: boolean,
  write: (actorId: string, tx: Database) => Promise<Saved | null>,
  { database, withAccess }: PostAccess
): Promise<PostWriteResult<Omit<Saved, "id">>> {
  let actorId: string | undefined
  try {
    const result = await withAccess(async (access, tx) => {
      const { actor, relationships } = await getPostScope(tx, access, content)
      actorId = actor.userId
      if (postId !== null && !isPostId(postId)) return { status: "unavailable" as const }
      const [resource] = postId ? await tx.select().from(post).where(eq(post.id, postId)).for("update") : []
      const targets = postId
        ? await tx
            .select({
              groupId: postTarget.groupId,
              voiceFamily: postTarget.voiceFamily,
              voiceCapability: postTarget.voiceCapability
            })
            .from(postTarget)
            .where(eq(postTarget.postId, postId))
        : []
      const context = { post: resource ?? null, relationships, targets }
      // Check the existing resource before exposing conflict information or considering new values.
      const request: PermissionRequest =
        action === "post.create" ? { action } : { action: action === "post.publish" ? "post.update" : action, context }
      access.requirePermission(request)
      if (postId && (!resource || !Number.isSafeInteger(revision) || resource.revision !== revision))
        return { status: "conflict" as const }
      if (content) {
        // Earlier editors can silently drop a capability from a scoped Target.
        if (content.voiceCapabilityTargetsSupported === false && targets.some(({ voiceCapability }) => voiceCapability))
          return { status: "unauthorized" as const }
        const proposed = {
          publisherGroupId: content.publisherGroupId,
          audienceAll: content.audienceAll,
          targets: content.targets
        }
        access.requirePermission({ action: "post.address", context: { ...context, proposed, publishing } })
        if (action === "post.publish")
          access.requirePermission({
            action,
            context: {
              ...context,
              post: resource ? { ...resource, publisherGroupId: proposed.publisherGroupId } : null
            }
          })
      }
      const saved = await write(actor.userId, tx)
      if (!saved) return { status: "unavailable" as const }
      const { id, ...rest } = saved
      return { status: "success" as const, postId: id, revision: resource ? resource.revision + 1 : 0, ...rest }
    }, database)
    if (result.status === "success")
      logger.info(loggedEvents[publishing ? "post.publish" : action], { postId: result.postId, actorId })
    return result
  } catch (error) {
    if (getErrorCode(error) === AUTHORIZATION_DENIED) return { status: "unauthorized" }
    // Keep the event names that alerts already match on: save, unpublish and discard.
    const event = action === "post.unpublish" ? "unpublish" : action === "post.discard" ? "discard" : "save"
    logger.error(`news.post.${event}-failed`, {
      postId,
      actorId,
      errorCode: getErrorCode(error),
      status: getErrorStatus(error),
      err: error
    })
    return { status: "failed" }
  }
}

/** Validate content before calling; identity, relationships and resources are reloaded here. */
export async function createPostCommand(
  access: PostAccess,
  { content, publish }: { content: lifecycle.PostContent; publish: boolean }
): Promise<PostWriteResult> {
  return writePost(
    "post.create",
    null,
    undefined,
    content,
    publish,
    (authorId, tx) => lifecycle.createPost(tx, { authorId, content, publish }),
    access
  )
}

/** Revision is mandatory for existing resources; stale saves preserve newer content. */
export async function saveDraftCommand(
  access: PostAccess,
  {
    postId,
    content,
    publish,
    revision
  }: { postId: string; content: lifecycle.PostContent; publish: boolean; revision: number }
): Promise<PostWriteResult> {
  return writePost(
    publish ? "post.publish" : "post.update",
    postId,
    revision,
    content,
    publish,
    (authorId, tx) => lifecycle.saveDraft(tx, { postId, authorId, content, publish }),
    access
  )
}

export async function editPublishedPostCommand(
  access: PostAccess,
  { postId, content, revision }: { postId: string; content: lifecycle.PostContent; revision: number }
): Promise<PostWriteResult> {
  return writePost(
    "post.update",
    postId,
    revision,
    content,
    false,
    (actorId, tx) => lifecycle.editPublishedPost(tx, { postId, actorId, content }),
    access
  )
}

export async function unpublishPostCommand(
  access: PostAccess,
  { postId, revision }: { postId: string; revision: number }
): Promise<PostWriteResult<{ unpublishedTo: UnpublishedTo }>> {
  return writePost(
    "post.unpublish",
    postId,
    revision,
    undefined,
    false,
    async (actorId, tx) => {
      const recalled = await lifecycle.unpublishPost(tx, postId)
      return recalled
        ? {
            id: postId,
            unpublishedTo: recalled.publisherGroupId
              ? ("group" as const)
              : recalled.authorId === actorId
                ? ("own" as const)
                : ("author" as const)
          }
        : null
    },
    access
  )
}

export async function discardDraftCommand(
  access: PostAccess,
  { postId, revision }: { postId: string; revision: number }
): Promise<PostWriteResult> {
  return writePost(
    "post.discard",
    postId,
    revision,
    undefined,
    false,
    async (authorId, tx) => ((await lifecycle.discardDraft(tx, { postId, authorId })) ? { id: postId } : null),
    access
  )
}
